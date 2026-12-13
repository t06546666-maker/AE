import { Capacitor } from '@capacitor/core';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api';
type Plan = { active: boolean; autopayAvailable: boolean; expiresAt: string | null; amount: number; planName: string; benefits: string[] };
let checkoutScript: Promise<void> | undefined;
function loadCheckout() {
  if ((window as any).Razorpay) return Promise.resolve();
  return checkoutScript ||= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script'); script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(); script.onerror = () => { checkoutScript = undefined; script.remove(); reject(Error('Could not open payment. Please retry.')); }; document.head.append(script);
  });
}
export function PucSubscriptionPlan({ compact = false }: { compact?: boolean }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const q = useQuery({ queryKey: ['puc-subscription'], queryFn: () => apiFetch<Plan>('/api/merchant/puc/subscription'), staleTime: 0, refetchOnMount: 'always' });
  async function subscribe() {
    if (busy || !q.data?.autopayAvailable || q.data.active) return;
    setBusy(true); setNotice('');
    try {
      await loadCheckout();
      const r = await apiFetch<{ key: string; subscription: { id: string; name: string; planName: string; amount: number } }>('/api/merchant/puc/subscription', { method: 'POST', body: JSON.stringify({ expectedAmount: q.data.amount, expectedName: q.data.planName }) });
      await new Promise<void>((resolve, reject) => {
        const checkout = new (window as any).Razorpay({ key: r.key, subscription_id: r.subscription.id, webview_intent: Capacitor.getPlatform() === 'android', name: 'Affiliate AE', description: `${r.subscription.planName} · ₹${r.subscription.amount} / month`, prefill: { name: r.subscription.name }, theme: { color: '#3158f5' }, handler: () => resolve(), modal: { ondismiss: () => reject(Error('AutoPay setup was cancelled.')) } });
        checkout.on('payment.failed', () => reject(Error('Payment authorization failed. Please retry.'))); checkout.open();
      });
      setNotice('Authorization received. Your plan becomes active after payment confirmation.');
    } catch (e) { setNotice((e as Error).message); }
    finally { setBusy(false); await client.invalidateQueries({ queryKey: ['puc-subscription'] }); await client.invalidateQueries({ queryKey: ['puc-config'] }); }
  }
  if (q.isPending) return <p>Loading payment availability…</p>;
  if (q.isError) return <p role="alert">{q.error.message}</p>;
  const plan = q.data;
  return <div style={{ textAlign: 'left', padding: '16px 0' }}>
    {!compact && <><h3 style={{ fontSize: 24, margin: '0 0 10px' }}>{plan.planName}</h3>
    <p style={{ color: 'var(--muted)', fontSize: 12 }}>Monthly plan · tax included</p>
    <p><strong style={{ fontSize: 36 }}>₹{plan.amount.toLocaleString('en-IN')}</strong> / month</p>
    {plan.benefits.length > 0 && <ul>{plan.benefits.map((text, i) => <li key={i}>{text}</li>)}</ul>}</>}
    {plan.active ? <p role="status">Plan active{plan.expiresAt ? ` until ${new Date(plan.expiresAt).toLocaleDateString('en-IN')}` : ''}. Your existing mandate retains its agreed price.</p> : <>
      <button className="button primary" disabled={busy || !plan.autopayAvailable} onClick={() => void subscribe()}>{busy ? 'Opening secure payment…' : plan.autopayAvailable ? `Subscribe · ₹${plan.amount}/month` : 'AutoPay activation pending'}</button>
      <p style={{ fontSize: 12, color: 'var(--muted)' }}>Review the monthly price and authorize your mandate in Razorpay before AutoPay starts.</p>
    </>}
    {notice && <p role="status">{notice}</p>}
  </div>;
}
