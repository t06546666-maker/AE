import { useState } from 'react';
import { CheckCircle2, AlertCircle, ShieldCheck } from 'lucide-react';
import { RazorpayCheckoutButton, type RazorpayVerifiedResult } from '../components/RazorpayCheckoutButton';

export function RazorpayCheckoutPage() {
  const [amountRupees, setAmountRupees] = useState('100');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [verified, setVerified] = useState<RazorpayVerifiedResult | null>(null);

  const parsedRupees = Number(amountRupees);
  const amountPaise = Number.isFinite(parsedRupees) ? Math.round(parsedRupees * 100) : 0;

  return (
    <main className="min-h-screen bg-[var(--bg,#f3f7fb)] text-[var(--text,#162235)] flex items-center justify-center p-4">
      <section className="panel w-full max-w-md space-y-4" style={{ padding: 24, borderRadius: 20 }}>
        <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-700">
          <ShieldCheck size={16} />
          <span>Razorpay Standard Checkout</span>
        </div>

        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Complete Payment</h1>
          <p style={{ fontSize: 13, color: 'var(--muted, #617086)', marginTop: 4 }}>
            Enter amount in INR (minimum ₹1.00 / 100 paise). Signature is verified server-side via HMAC-SHA256.
          </p>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 700 }}>
          Amount (₹ INR)
          <input
            type="number"
            min="1"
            step="1"
            value={amountRupees}
            onChange={(e) => {
              setAmountRupees(e.target.value);
              setErrorMessage('');
              setStatusMessage('');
            }}
          />
          <small style={{ color: 'var(--muted, #617086)' }}>
            Order payload: {amountPaise >= 100 ? `${amountPaise} paise` : 'Minimum 100 paise required'}
          </small>
        </label>

        {errorMessage && (
          <div role="alert" className="tag danger" style={{ padding: '10px 12px', borderRadius: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} />
            <span>{errorMessage}</span>
          </div>
        )}

        {statusMessage && !errorMessage && (
          <div role="status" className="tag info" style={{ padding: '10px 12px', borderRadius: 12 }}>
            {statusMessage}
          </div>
        )}

        {verified && (
          <div className="tag success" style={{ padding: '12px', borderRadius: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800 }}>
              <CheckCircle2 size={16} />
              <span>Payment Verified!</span>
            </div>
            <small>Payment ID: {verified.razorpay_payment_id}</small>
            <small>Order ID: {verified.razorpay_order_id}</small>
          </div>
        )}

        <RazorpayCheckoutButton
          amountPaise={amountPaise}
          name="AE"
          description="Razorpay Standard Web Checkout"
          className="button primary full-button"
          onSuccess={(result) => {
            setErrorMessage('');
            setStatusMessage('');
            setVerified(result);
          }}
          onDismiss={() => {
            setErrorMessage('');
            setStatusMessage('Checkout closed before payment was completed.');
          }}
          onError={(msg) => {
            setVerified(null);
            setStatusMessage('');
            setErrorMessage(msg);
          }}
        />
      </section>
    </main>
  );
}

