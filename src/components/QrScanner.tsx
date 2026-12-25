import {CheckoutCoupon,type CheckoutCouponValue} from './CheckoutCoupon';
import { uiText } from '../uiText';
import { maskedPhone } from '../maskedPhone';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { ArrowLeft, Camera, CheckCircle2, RefreshCw, ScanLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { apiFetch } from '../api';
import type { Customer, RewardSettings } from '../types';
import { formatPoints } from '../utils';
import { useToast } from '../toast';
import { ScannedCheckout } from './ScannedCheckout';
import { flatDiscountOptions } from '../flatDiscount';
import { useNavigate } from 'react-router-dom';

type ScannerInstance = { start: (...args: unknown[]) => Promise<unknown>; stop: () => Promise<unknown>; clear: () => void };

function cameraErrorMessage(cause: unknown, t: TFunction) {
  const message = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause || '');
  const normalized = message.toLowerCase();

  if (normalized.includes('notallowed') || normalized.includes('permission') || normalized.includes('denied')) {
    return t('scanner.permission');
  }
  if (normalized.includes('notfound') || normalized.includes('requested device not found') || normalized.includes('no cameras')) {
    return t('scanner.notFound');
  }
  if (normalized.includes('notreadable') || normalized.includes('could not start video') || normalized.includes('trackstarterror')) {
    return t('scanner.busy');
  }
  return message || t('scanner.failed');
}

export default function QrScanner({ settings, autoStart = false, mode = 'earn', merchantId, onDone, shopRequest }: { settings: RewardSettings; autoStart?: boolean; mode?: 'earn' | 'redeem'; merchantId?: string; onDone?: () => void; shopRequest?: {id:string;customerCode:string;action:'earn'|'combined'}; }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [scanner, setScanner] = useState<ScannerInstance | null>(null);
  const [customer, setCustomer] = useState<(Customer & { isNewToMerchant?: boolean }) | null>(null);
  const [shopRequestLoading, setShopRequestLoading] = useState(Boolean(shopRequest));
  const [shopRequestError, setShopRequestError] = useState('');
  const [shopRequestRetry, setShopRequestRetry] = useState(0);
  const [message, setMessage] = useState(() => t('scanner.secure'));
  const [starting, setStarting] = useState(false);
  const [amount, setAmount] = useState('');
  const campaign=useQuery({queryKey:['merchant-campaign-discount',merchantId],queryFn:()=>apiFetch<{enabled:boolean;amount:number;revision:number}>('/api/merchant/campaign-discount'),staleTime:0,refetchOnWindowFocus:true});
  const [couponChecking,setCouponChecking]=useState(false);
  const [coupon,setCoupon]=useState<CheckoutCouponValue|null>(null);
  const [notes, setNotes] = useState('');
  const [pointsToRedeem, setPointsToRedeem] = useState('100');
  const [discountType, setDiscountType] = useState<'percentage' | 'flat' | 'none'>(settings.merchantDiscountType ?? 'percentage');
  const [discountValue, setDiscountValue] = useState(String(settings.merchantDiscountType === 'flat' ? (settings.merchantFlatDiscount ?? 50) : (settings.merchantRedeemDiscount ?? 5)));
  const [redeemResult, setRedeemResult] = useState<{discountAmount: number; newBalance: number} | null>(null);
  const [transactionMode, setTransactionMode] = useState<'earn' | 'redeem' | 'combined'>(mode);
  const [paymentMode, setPaymentMode] = useState<'pilot_app_only' | 'cash'>('pilot_app_only');
  const [paymentTransactionId, setPaymentTransactionId] = useState('');

  useEffect(() => {
    if (!shopRequest) return;
    let active = true;
    setShopRequestLoading(true);
    setShopRequestError('');
    apiFetch<{customer:Customer}>(`/api/customers/scan/${encodeURIComponent(shopRequest.customerCode)}`).then(data=>{
      if(active){setCustomer(data.customer);setTransactionMode(shopRequest.action);}
    }).catch(error=>{if(active)setShopRequestError(error instanceof Error ? error.message : 'Could not load this customer checkout.');})
      .finally(()=>{if(active)setShopRequestLoading(false);});
    return()=>{active=false;};
  }, [shopRequest?.id, shopRequestRetry]);
  useEffect(() => {
    if (discountType !== 'flat' || paymentTransactionId) return;
    const options = flatDiscountOptions(Number(amount));
    if (!options.includes(Number(discountValue))) {
      const preferred = settings.merchantFlatDiscount ?? 2;
      const next = options.includes(preferred) ? preferred : options[0];
      if (next !== undefined) setDiscountValue(String(next));
    }
  }, [amount, discountType, discountValue, paymentTransactionId, settings.merchantFlatDiscount]);

  const [percentage, setPercentage] = useState(settings.merchantEarnPoints || (settings.earnOptions?.[0] || 10));
  const locked = useRef(false);
  const checkoutKey = useRef(crypto.randomUUID());
  const redeemKey = useRef(crypto.randomUUID());
  useEffect(() => {
    checkoutKey.current = crypto.randomUUID();
    redeemKey.current = crypto.randomUUID();
  }, [customer?.id, amount, percentage, transactionMode, discountType, discountValue, notes, paymentMode]);
  const scannerRef = useRef<ScannerInstance | null>(null);
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  async function stopCamera(instance = scannerRef.current) {
    if (!instance) return;
    try { await instance.stop(); } catch { /* camera may already be stopped */ }
    try { instance.clear(); } catch { /* reader was already removed */ }
    if (scannerRef.current === instance) {
      scannerRef.current = null;
      setScanner(null);
    }
  }

  useEffect(() => () => {
    const activeScanner = scannerRef.current;
    scannerRef.current = null;
    if (activeScanner) {
      void activeScanner.stop().catch(() => undefined).finally(() => {
        try { activeScanner.clear(); } catch { /* reader was already removed */ }
      });
    }
  }, []);

  async function handleDecoded(decoded: string, instance: ScannerInstance) {
    if (locked.current) return;
    let payload: { id?: string; transactionMode?: string };
    try {
      payload = JSON.parse(decoded) as { id?: string; transactionMode?: string };
    } catch {
      // Customer QR screens use the compact customer ID directly. Accept
      // that legacy/plain format as well as the JSON payload used by the
      // merchant-generated QR codes.
      const plainId = decoded.trim();
      if (!plainId) { setMessage(t('scanner.invalid')); return; }
      payload = { id: plainId };
    }
    if (!payload.id) { setMessage(t('scanner.missingId')); return; }
    locked.current = true;
    setMessage(t('scanner.verifying'));
    try {
      const [data] = await Promise.all([
        apiFetch<{ customer: Customer & { isNewToMerchant?: boolean } }>(`/api/customers/scan/${encodeURIComponent(payload.id)}`),
        stopCamera(instance),
      ]);
      setCustomer(data.customer);
      setTransactionMode(payload.transactionMode === 'earn' ? "earn" : "combined");
      setNotes('');
      setAmount('');
      setPaymentTransactionId('');
      setMessage(t('scanner.verified'));
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : t('scanner.customerFailed'));
      locked.current = false;
    }
  }

  async function startCamera() {
    if (starting || scanner) return;
    setStarting(true); setCustomer(null); locked.current = false; setMessage(`${t('scanner.starting')}...`);
    let instance: ScannerInstance | null = null;
    try {
      if (!window.isSecureContext) throw new Error(t('scanner.secureError'));
      if (!navigator.mediaDevices?.getUserMedia) throw new Error(t('scanner.unsupported'));

      // Explicitly ask for camera permission first to ensure the prompt appears
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        stream.getTracks().forEach(track => track.stop());
      } catch (err) {
        throw new Error(t('scanner.permission'));
      }

      instance = new Html5Qrcode('react-qr-reader', {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false,
      }) as unknown as ScannerInstance;
      const activeInstance = instance;
      scannerRef.current = activeInstance;
      setScanner(activeInstance);
      await activeInstance.start(
        { facingMode: 'environment' },
        {
          fps: 18,
          qrbox: (width: number, height: number) => {
            const size = Math.floor(Math.min(width, height) * 0.76);
            return { width: size, height: size };
          },
          aspectRatio: 1,
          disableFlip: false,
        },
        (decoded: string) => { void handleDecoded(decoded, activeInstance); },
        () => undefined,
      );
      setMessage(t('scanner.pointCamera'));
    } catch (cause) {
      if (instance) {
        try { await instance.stop(); } catch { /* camera did not finish starting */ }
        try { instance.clear(); } catch { /* reader was already removed */ }
      }
      if (scannerRef.current === instance) scannerRef.current = null;
      setScanner(null);
      setMessage(cameraErrorMessage(cause, t));
    } finally { setStarting(false); }
  }

  useEffect(() => {
    if (!autoStart) return undefined;
    const timer = window.setTimeout(() => { void startCamera(); }, 150);
    return () => window.clearTimeout(timer);
  }, [autoStart]);

  const checkout = useMutation({
    mutationFn: (verifiedPaymentId?: string) => apiFetch<{ purchase: { points_earned: number }; discountAmount?: number; cashPaymentRecorded?: boolean | null; whatsapp: { queued?: boolean; sent?: boolean } }>('/api/checkouts', {
      method: 'POST',
      headers: { 'Idempotency-Key': checkoutKey.current },
      body: JSON.stringify({ customerCode: shopRequest?.customerCode || customer?.id, shopRequestId: shopRequest?.id, amount: Number(amount), campaignRevision:campaign.data?.revision,rewardPercentage: percentage, pointsToRedeem: transactionMode === 'combined' && discountType !== 'none' ? 100 : 0, discountType, discountValue: Number(discountValue), paymentMode, location: notes.trim() || 'In-store',...(coupon?{couponCode:coupon.code}:{}) }),
    }),
    onSuccess(data) {
      showToast(paymentMode === 'cash' ? `Cash received ✓ ₹${Math.max(0, Number(amount) - Number(data.discountAmount || 0)).toFixed(2)} · checkout complete${data.cashPaymentRecorded === false ? ' (payment record could not sync)' : ''}` : t('scanner.checkoutSaved', { points: formatPoints(data.purchase.points_earned) }), data.cashPaymentRecorded === false ? 'error' : 'success');
      setCustomer(null); setCoupon(null); setAmount(''); locked.current = false;
      setPaymentTransactionId(''); setPointsToRedeem('100');
      setPaymentMode('pilot_app_only');
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['merchant-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['merchant-points'] });
      if (onDone) onDone(); else navigate('/dashboard', { replace: true });
    },
    onError(error) { showToast(error.message, 'error'); },
  });

  async function payAndCheckout() {
    checkout.mutate(undefined);
  }

  const eligibleAmount = Number(amount);
  const points = eligibleAmount < 1 ? 0 : eligibleAmount < 10 ? 1 : eligibleAmount < 50 ? 2 : eligibleAmount < 100 ? 5 : Math.min(100, Math.round(eligibleAmount * percentage) / 100);

  const redeem = useMutation({
    mutationFn: () => apiFetch<{ discountAmount: number; newBalance: number }>(`/api/merchants/${merchantId}/redeem`, {
      method: 'POST',
      headers: { 'Idempotency-Key': redeemKey.current },
      body: JSON.stringify({
        customerCode: customer?.id,
        transactionAmount: Number(amount),
        pointsToRedeem: 100,
        discountType,
        discountValue: Number(discountValue),
      })
    }),
    onSuccess(data) {
      setRedeemResult(data);
      showToast('Redemption successful!', 'success');
      setAmount(''); setPointsToRedeem('100'); locked.current = false;
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
    },
    onError(error) { showToast(error.message, 'error'); },
  });

  const shopDiscount=transactionMode==='combined'&&discountType!=='none'?Math.round(Math.min(Number(amount)||0,Math.max(0,discountType==='flat'?Number(discountValue)||0:(Number(amount)||0)*(Number(discountValue)||0)/100))*100)/100:0;
  const campaignDiscount=campaign.data?.enabled?Math.min(campaign.data.amount,Math.max(0,(Number(amount)||0)-shopDiscount)):0;
  const postScan = customer ? <ScannedCheckout campaignDiscount={campaignDiscount} couponDiscount={coupon?.value||0} couponControl={<CheckoutCoupon customerCode={shopRequest?.customerCode||customer.id} bill={Number(amount)||0} regularDiscount={shopDiscount+campaignDiscount} busy={checkout.isPending} onChange={setCoupon} onChecking={setCouponChecking}/>} customer={customer} combined={transactionMode === 'combined'} setCombined={value=>setTransactionMode(value?'combined':'earn')} amount={amount} setAmount={setAmount} rate={percentage} setRate={setPercentage} rates={Array.from(new Set([percentage,...(settings.earnOptions || [5,10,20,30,50])])).filter(n=>n>=1 && n<=100)} discountType={discountType} setDiscountType={setDiscountType} discountValue={discountValue} setDiscountValue={setDiscountValue} points={points} notes={notes} setNotes={setNotes} busy={checkout.isPending||couponChecking||campaign.isPending||campaign.isError} paymentLocked={false} onSubmit={()=>void payAndCheckout()} onBack={()=>{setCustomer(null);setPaymentTransactionId('');locked.current=false;setMessage(t('scanner.ready'));}}/> : null;

  if (shopRequest && !customer) {
    return <section className="panel scanner-panel">
      <div className="panel-heading"><div><h2>{uiText('Checkout request')}</h2><p>{shopRequest.action === 'combined' ? uiText('Redeem + Earn') : uiText('Issue points')}</p></div><CheckCircle2 /></div>
      <div className="checkout-panel" aria-live="polite">
        {shopRequestLoading ? <p role="status">{uiText('Loading customer checkout…')}</p> : shopRequestError ? <><p role="alert">{shopRequestError}</p><button type="button" className="button primary" onClick={() => setShopRequestRetry(value => value + 1)}><RefreshCw size={17}/>{uiText('Try again')}</button></> : <p role="status">{uiText('Preparing checkout…')}</p>}
        <button type="button" className="button secondary" onClick={() => navigate('/shop-checkout')}><ArrowLeft size={17}/>{uiText('Back to requests')}</button>
      </div>
    </section>;
  }

  return postScan || (
    <section className="panel scanner-panel">
      <div className="panel-heading"><div><h2>{mode === 'redeem' ? uiText("Redeem Points") : t('scanner.title')}</h2><p>{mode === 'redeem' ? uiText("Scan customer QR to apply discount") : t('scanner.subtitle')}</p></div><ScanLine /></div>
      <div className="scanner-grid">
        <div>
          <div className="scanner-view">
            <div className="qr-reader-host" id="react-qr-reader" />
            {!scanner ? <div className="camera-off"><Camera size={30} /><span>{t('scanner.cameraOff')}</span></div> : null}
          </div>
          <div className="scanner-actions">
            <button type="button" className="button primary" disabled={Boolean(shopRequest) || starting || Boolean(scanner)} onClick={startCamera}><ScanLine size={17} />{t(starting ? 'scanner.starting' : 'scanner.scan')}</button>
            {!scanner && !customer && locked.current ? <button type="button" className="icon-button" title={t('scanner.scanAgain')} onClick={() => { locked.current = false; setMessage(t('scanner.ready')); }}><RefreshCw /></button> : null}
          </div>
          <p className="scanner-message">{message}</p>
        </div>
        <div className="checkout-panel">
          {customer ? (
            <div className="verified-customer">
              <div className="verified-title"><CheckCircle2 /><div><h3>{customer.name}</h3><p>{maskedPhone(customer.phone)} · {customer.id}</p></div></div>
              {customer.isNewToMerchant ? <span className="tag info">{t('scanner.newConnection')}</span> : null}
              <p className="balance-line">{t('scanner.currentBalance')} <strong>{formatPoints(customer.rewardPoints)}{uiText(" points")}</strong></p>
              <label className="scanner-mode-field">{uiText("Transaction type ")}<select disabled={Boolean(shopRequest)} value={transactionMode} onChange={(event) => { setTransactionMode(event.target.value as 'earn' | 'redeem' | 'combined'); setRedeemResult(null); }}>
                  <option value="earn">{uiText("Issue points")}</option>
                  <option value="redeem" disabled={discountType==='none'}>{uiText("Redeem points")}</option>
                  <option value="combined" disabled={discountType==='none'}>{uiText("Both: redeem + issue points")}</option>
                </select>
              </label>
              {redeemResult ? (
                <div style={{ textAlign: 'center', padding: '20px' }}>
                  <CheckCircle2 size={48} color="var(--success)" style={{ margin: '0 auto 16px' }} />
                  <h3 style={{ margin: '0 0 8px' }}>{uiText("Redemption Successful")}</h3>
                  <div style={{ background: 'var(--bg-inset)', padding: '16px', borderRadius: '8px', marginBottom: '24px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span>{uiText("Discount:")}</span><strong style={{ color: 'var(--success)' }}>₹{redeemResult.discountAmount.toFixed(2)}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>{uiText("Remaining pts:")}</span><strong>{redeemResult.newBalance}{uiText(" pts")}</strong>
                    </div>
                  </div>
                  <button type="button" className="button primary full-button" onClick={() => { setRedeemResult(null); setCustomer(null); onDone?.(); }}>{uiText("Done")}</button>
                </div>
              ) : transactionMode === 'redeem' ? (
                <>
                  <div className="purchase-fields">
                    <label>{uiText("Transaction Amount (₹)")}<input className="amount-input" type="number" min="1" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
                    <label>{uiText("Points to Redeem (fixed)")}<input className="amount-input" type="number" value="100" readOnly /></label>
                    <label>{uiText("Discount type")}<select value={discountType} onChange={(event) => setDiscountType(event.target.value as 'percentage' | 'flat')}><option value="percentage">{uiText("Percentage (%)")}</option><option value="flat">{uiText("Flat (₹)")}</option></select></label>
                    <label>{discountType === 'flat' ? uiText("Discount amount (₹)") : uiText("Discount percentage (%)")}<input className="amount-input" type="number" min="0" value={discountValue} onChange={(event) => setDiscountValue(event.target.value)} /></label>
                  </div>
                  <p className="amount-rule" style={{marginBottom: 10}}>{uiText("Available: ")}{formatPoints(customer.rewardPoints)}{uiText(" pts · Fixed 100 pts · ")}{discountType === 'flat' ? `₹${Number(discountValue || 0).toFixed(2)} flat discount` : `${Number(discountValue || 0)}% discount`}</p>
                  <button type="button" className="button primary full-button" disabled={Number(amount) < 1 || Number(pointsToRedeem) < 100 || redeem.isPending} onClick={() => redeem.mutate()}>{redeem.isPending ? uiText("Processing...") : uiText("Calculate & Redeem")}</button>
                </>
              ) : (
                <>
                  <div className="purchase-fields">
                    <label>{t('registration.purchaseAmount')}<input className="amount-input" type="number" min="1" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
                    <label>{uiText("Points per INR 100")}<select value={percentage} onChange={(event) => setPercentage(Number(event.target.value))}>{(settings.earnOptions || [5, 10, 20, 30, 50]).filter((option: number) => option >= 1 && option <= 100).map((option: number) => <option key={option} value={option}>{option}{uiText(" pts")}</option>)}</select></label>
                    {transactionMode === 'combined' ? <><label>{uiText("Points to Redeem (fixed)")}<input className="amount-input" type="number" value="100" readOnly /></label><label>{uiText("Discount type")}<select value={discountType} onChange={(event) => setDiscountType(event.target.value as 'percentage' | 'flat')}><option value="percentage">{uiText("Percentage (%)")}</option><option value="flat">{uiText("Flat (₹)")}</option></select></label><label>{discountType === 'flat' ? uiText("Discount amount (₹)") : uiText("Discount percentage (%)")}<input className="amount-input" type="number" min="0" value={discountValue} onChange={(event) => setDiscountValue(event.target.value)} /></label></> : null}
                  </div>
                  <div className="point-preview"><strong>{formatPoints(points)}{uiText(" points")}</strong></div>
                  <p className="amount-rule">{uiText("INR 1-9: 1 pt · INR 10-49: 2 pts · INR 50-99: 5 pts · INR 100+: selected rate per INR 100 · Maximum 100 pts")}</p>
                  <button type="button" className="button primary full-button" disabled={Number(amount) < 1 || (transactionMode === 'combined' && Number(pointsToRedeem) < 100) || checkout.isPending} onClick={() => void payAndCheckout()}>{transactionMode === 'combined' ? uiText("Complete Purchase, Redeem & Issue Points") : t(checkout.isPending ? 'scanner.processing' : 'scanner.complete')}</button>
                </>
              )}
            </div>
          ) : <div className="scan-placeholder"><ScanLine size={30} /><p>{t('scanner.begin')}</p></div>}
        </div>
      </div>
    </section>
  );
}
