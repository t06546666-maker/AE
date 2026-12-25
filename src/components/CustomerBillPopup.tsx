import {CustomerPaymentNotice,type PaymentNotice} from './CustomerPaymentNotice';
import {useNavigate} from 'react-router-dom';
import {App as NativeApp} from '@capacitor/app';
import { uiText } from '../uiText';
import { useState,useRef,useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { apiFetch } from '../api';
import { formatCurrency } from '../utils';
import { Banknote, CheckCircle2, QrCode, ReceiptText, X } from 'lucide-react';
import './customer-bill-popup.css';

type UpiApp = { id: string; name: string };
const upi = registerPlugin<{ list(): Promise<{ apps: UpiApp[] }>; open(options: { id: string }): Promise<void> }>('UpiApps');
type Bill = { id: string; merchantName: string; total: number; discount: number; regularDiscount?:number; campaignDiscount?:number; couponCode?:string|null; couponDiscount?:number; payable: number; paymentMode?: 'cash' | 'customer_payment'; paymentStatus?: 'paid' | 'pending' };
export function CustomerBillPopup({ customerId,onVisibilityChange }: { customerId: string;onVisibilityChange?:(visible:boolean)=>void }) {
  const client = useQueryClient(),navigate=useNavigate();
  const [notice,setNotice]=useState<PaymentNotice|null>(null);
  const pendingUpi=useRef<{bill:Bill;departed:boolean}|null>(null);
  useEffect(()=>{let active=true;const changed=(foreground:boolean)=>{const pending=pendingUpi.current;if(!active||!pending)return;if(!foreground){pending.departed=true;return;}if(pending.departed){pendingUpi.current=null;setNotice({kind:'upi',bill:pending.bill});}};const visibility=()=>changed(!document.hidden);document.addEventListener('visibilitychange',visibility);const listener=Capacitor.isNativePlatform()?NativeApp.addListener('appStateChange',state=>changed(state.isActive)):null;return()=>{active=false;document.removeEventListener('visibilitychange',visibility);void listener?.then(handle=>handle.remove()).catch(()=>{});};},[]);
  async function finishNotice(){if(!notice||busy)return;setBusy(true);setError('');try{await apiFetch(`/api/customer/checkout-bills/${notice.bill.id}/dismiss`,{method:'POST'});client.setQueryData<{bills:Bill[]}>(['customer','checkout-bills',customerId],old=>old?{bills:old.bills.filter(b=>b.id!==notice.bill.id)}:old);setNotice(null);navigate('/customer/home');void client.invalidateQueries({queryKey:['customer','checkout-bills']});}catch{setError('Could not close this bill. Please try again.');}finally{setBusy(false);}}
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [upiApps, setUpiApps] = useState<UpiApp[]>([]);
  const bills = useQuery({ queryKey: ['customer', 'checkout-bills', customerId], queryFn: ({ signal }) => apiFetch<{ bills: Bill[] }>('/api/customer/checkout-bills', { signal }), refetchInterval: query => query.state.data?.bills?.length ? 2000 : 30000 });
  const bill = bills.data?.bills[0];
  useEffect(()=>{if(!bills.isPending)onVisibilityChange?.(Boolean(bill||notice));},[bills.isPending,bill?.id,notice,onVisibilityChange]);
  useEffect(()=>{if(bill?.id)void client.invalidateQueries({queryKey:['customer','shop-coupon',customerId]});},[bill?.id,client,customerId]);
  async function dismiss() {
    if (!bill || busy) return;
    setBusy(true); setError('');
    try { await apiFetch(`/api/customer/checkout-bills/${bill.id}/dismiss`, { method: 'POST' }); await client.invalidateQueries({ queryKey: ['customer', 'checkout-bills'] }); }
    catch { setError('Could not close this bill. Please try again.'); }
    finally { setBusy(false); }
  }
  async function chooseUpiApp() {
    if (opening) return;
    setError('');
    if (Capacitor.getPlatform() !== 'android') { setError(uiText('Open AE on your Android phone to launch an installed UPI app.')); return; }
    setOpening(true);
    try {
      const { apps } = await upi.list();
      if (!apps.length) { setError(uiText('No supported UPI app was found. Install or update your UPI app, then try again.')); return; }
      setUpiApps(apps);
    }
    catch { setError(uiText('Could not find an installed UPI app. Please try again on your Android phone.')); }
    finally { setOpening(false); }
  }
  async function openUpiApp(app: UpiApp) {
    if (opening) return;
    setOpening(true); setError('');
    try { if(!bill)return;pendingUpi.current={bill:{...bill},departed:false};await upi.open({ id: app.id }); setUpiApps([]); }
    catch { pendingUpi.current=null;setError(uiText('Could not open this UPI app. Try another one.')); }
    finally { setOpening(false); }
  }
  if(notice)return <CustomerPaymentNotice notice={notice} busy={busy} error={error} onContinue={()=>void finishNotice()}/>;
  if (!bill) return null;
  const couponDiscount=Math.max(0,Number(bill.couponDiscount||0));
  const campaignDiscount=Math.max(0,Number(bill.campaignDiscount||0));
  const regularDiscount=Math.max(0,Number(bill.regularDiscount??Math.max(0,bill.discount-couponDiscount-campaignDiscount)));
  const cashReceived = bill.paymentMode === 'cash' && bill.paymentStatus === 'paid';
  return <div className="modal-backdrop ae-bill-backdrop"><section className="modal ae-bill" role="dialog" aria-modal="true" aria-labelledby="ae-bill-title">
    <header className="ae-bill-header"><span className="ae-bill-icon"><ReceiptText size={22}/></span><div><h2 id="ae-bill-title">{uiText("Your bill")}</h2><p>{bill.merchantName}</p></div><button type="button" className="icon-button" aria-label={uiText("Close bill")} disabled={busy} onClick={() => void dismiss()}><X size={20}/></button></header>
    <div className="ae-bill-amount"><span>{cashReceived ? uiText("Amount paid") : uiText("Amount to pay")}</span><strong>{formatCurrency(bill.payable)}</strong><small>{cashReceived ? uiText("Paid in cash") : couponDiscount > 0 ? uiText("After discounts and coupon") : regularDiscount+campaignDiscount > 0 ? uiText("After discounts") : uiText("Bill total")}</small></div>
    <dl className="ae-bill-breakdown"><div><dt>{uiText("Bill total")}</dt><dd>{formatCurrency(bill.total)}</dd></div>{(couponDiscount>0||bill.couponCode)&&<div><dt>{uiText("Coupon")}</dt><dd>− {formatCurrency(couponDiscount)}</dd></div>}{campaignDiscount>0&&<div><dt>{uiText("Campaign discount")}</dt><dd>− {formatCurrency(campaignDiscount)}</dd></div>}{(couponDiscount>0||bill.couponCode||regularDiscount>0)&&<div><dt>{uiText("Shop discount")}</dt><dd>− {formatCurrency(regularDiscount)}</dd></div>}</dl>
    {cashReceived ? <div className="ae-bill-cash-confirmed" role="status"><CheckCircle2 size={23}/><div><strong>{uiText("Cash received")}</strong><span>{uiText("The merchant confirmed this payment. No further payment is due.")}</span></div></div> : <>
      <div className="ae-bill-payment-options">
        <button type="button" className="ae-bill-cash" disabled={busy || opening} onClick={() => {pendingUpi.current=null;setError('');setNotice({kind:'cash',bill:{...bill}});}}><Banknote size={19}/>{uiText("Pay with cash")}</button>
        <button type="button" className="button primary ae-bill-pay" disabled={opening || busy} onClick={() => void chooseUpiApp()}>{opening ? uiText("Opening UPI apps…") : uiText("Scan shop QR in UPI app")}<QrCode size={18}/></button>
      </div>
      {upiApps.length > 0 && <div className="ae-bill-apps" aria-label={uiText("Choose a UPI app")}><h3>{uiText("Choose a UPI app")}</h3><div>{upiApps.map(app => <button type="button" className="ae-bill-app" key={app.id} disabled={opening} onClick={() => void openUpiApp(app)}><span className={`ae-bill-app-mark ${app.name.toLowerCase().replace(/[^a-z]/g, '')}`}>{app.name[0]}</span>{app.name}<QrCode size={16}/></button>)}</div></div>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <p className="ae-bill-note">{uiText("This only opens your UPI app. Choose Scan QR there and scan the shop’s own QR code. AE does not start or confirm a payment.")}</p>
    </>}
  </section></div>;
}
