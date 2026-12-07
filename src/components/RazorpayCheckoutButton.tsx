import { useState } from 'react';
import { CreditCard, Loader2 } from 'lucide-react';
import { apiFetch } from '../api';

export type RazorpayVerifiedResult = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  amount: number;
  currency: string;
};

type RazorpayCheckoutButtonProps = {
  amountPaise: number;
  currency?: string;
  receipt?: string;
  name?: string;
  description?: string;
  prefill?: { name?: string; email?: string; contact?: string };
  label?: string;
  className?: string;
  disabled?: boolean;
  onSuccess?: (result: RazorpayVerifiedResult) => void;
  onDismiss?: () => void;
  onError?: (message: string) => void;
};

function ensureRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if ((window as unknown as { Razorpay?: unknown }).Razorpay) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      const done = () =>
        resolve(Boolean((window as unknown as { Razorpay?: unknown }).Razorpay));
      existing.addEventListener('load', done, { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      window.setTimeout(done, 1500);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function RazorpayCheckoutButton({
  amountPaise,
  currency = 'INR',
  receipt,
  name = 'AE Checkout',
  description = 'Standard Web Checkout',
  prefill,
  label,
  className = 'button primary',
  disabled = false,
  onSuccess,
  onDismiss,
  onError,
}: RazorpayCheckoutButtonProps) {
  const [busy, setBusy] = useState(false);

  async function handlePay() {
    if (busy || disabled) return;
    if (!Number.isInteger(amountPaise) || amountPaise < 100) {
      onError?.('Amount must be at least 100 paise (INR 1.00).');
      return;
    }

    const publicKey = import.meta.env.VITE_RAZORPAY_KEY_ID;
    if (!publicKey) {
      onError?.('VITE_RAZORPAY_KEY_ID is not configured.');
      return;
    }

    setBusy(true);
    try {
      const sdkLoaded = await ensureRazorpayScript();
      const RazorpayCtor = (window as unknown as { Razorpay?: new (opts: Record<string, unknown>) => {
        open: () => void;
        on: (event: string, cb: (payload: { error?: { description?: string } }) => void) => void;
      } }).Razorpay;

      if (!sdkLoaded || !RazorpayCtor) {
        throw new Error('Razorpay Checkout script failed to load. Check internet connectivity.');
      }

      const orderData = await apiFetch<{ order_id: string; amount: number; currency: string }>(
        '/api/create-order',
        {
          method: 'POST',
          body: JSON.stringify({
            amount: amountPaise,
            currency,
            receipt: receipt || `ae_rcpt_${Date.now()}`,
          }),
        }
      );
      if (!orderData?.order_id) {
        throw new Error('Could not create Razorpay order.');
      }

      const options: Record<string, unknown> = {
        key: publicKey,
        amount: orderData.amount,
        currency: orderData.currency,
        name,
        description,
        order_id: orderData.order_id,
        prefill,
        theme: { color: '#087a4b' },
        modal: {
          ondismiss: () => {
            setBusy(false);
            onDismiss?.();
          },
        },
        handler: async (response: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verifyData = await apiFetch<{
              success: boolean;
              verified: boolean;
              razorpay_order_id: string;
              razorpay_payment_id: string;
            }>('/api/verify-payment', {
              method: 'POST',
              body: JSON.stringify({
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });
            if (!verifyData?.verified) {
              throw new Error('Payment signature verification failed.');
            }
            onSuccess?.({
              razorpay_order_id: verifyData.razorpay_order_id,
              razorpay_payment_id: verifyData.razorpay_payment_id,
              amount: orderData.amount,
              currency: orderData.currency,
            });
          } catch (verifyErr) {
            onError?.(verifyErr instanceof Error ? verifyErr.message : 'Payment verification failed.');
          } finally {
            setBusy(false);
          }
        },
      };

      const rzp = new RazorpayCtor(options);
      rzp.on('payment.failed', (failure) => {
        setBusy(false);
        onError?.(failure?.error?.description || 'Payment failed in Razorpay checkout.');
      });
      rzp.open();
    } catch (err) {
      setBusy(false);
      onError?.(err instanceof Error ? err.message : 'Unable to start Razorpay checkout.');
    }
  }

  return (
    <button
      type="button"
      className={className}
      disabled={busy || disabled}
      onClick={() => void handlePay()}
    >
      {busy ? <Loader2 size={16} className="animate-spin" /> : <CreditCard size={16} />}
      <span>{busy ? 'Opening Checkout…' : label || `Pay ₹${(amountPaise / 100).toFixed(2)}`}</span>
    </button>
  );
}
