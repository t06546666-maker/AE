-- Run once in Supabase SQL Editor to store PUC recurring-payment state.
BEGIN;
ALTER TABLE public.merchants
  ADD COLUMN IF NOT EXISTS puc_subscription_id TEXT,
  ADD COLUMN IF NOT EXISTS puc_subscription_status TEXT,
  ADD COLUMN IF NOT EXISTS puc_subscription_last_payment_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS puc_subscription_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS puc_subscription_mandate_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS merchants_puc_subscription_id_unique
  ON public.merchants (puc_subscription_id)
  WHERE puc_subscription_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.puc_subscription_events (
  event_id TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL,
  merchant_id UUID NOT NULL REFERENCES public.merchants(id),
  event_type TEXT NOT NULL,
  payment_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS puc_subscription_events_merchant_idx
  ON public.puc_subscription_events (merchant_id, created_at DESC);

ALTER TABLE public.puc_subscription_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.puc_subscription_events FROM anon, authenticated;
GRANT ALL ON public.puc_subscription_events TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
