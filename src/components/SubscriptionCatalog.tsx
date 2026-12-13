import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api';
import { SubscriptionPayButton, SubscriptionAccount, useMerchantSubscription } from './MerchantSubscription';

type Plan = { id: string; name: string; monthly: number; active: boolean; benefits: string[]; categories: string[]; paymentUrl: string; features?: string[] };
type Catalog = { plans: Plan[] };

export function SubscriptionCatalog({ admin = false }: { admin?: boolean; puc?: boolean }) {
  const client = useQueryClient();
  const subscription=useMerchantSubscription(!admin);
  const query = useQuery({ queryKey: ['subscription-catalog', admin], queryFn: ({ signal }) => apiFetch<Catalog>('/api/subscription-catalog', { signal }), staleTime: 0, refetchOnMount: 'always' });
  const [draft, setDraft] = useState<Plan[] | null>(null);
  const [notice, setNotice] = useState('');
  const save = useMutation({ mutationFn: () => apiFetch<Catalog>('/api/subscription-catalog', { method: 'PUT', body: JSON.stringify({ plans: draft || query.data?.plans }) }), onSuccess: () => { setNotice('Plans saved. Merchants will see the changes when they reopen Subscription.'); setDraft(null); void client.invalidateQueries({ queryKey: ['subscription-catalog'] }); } });
  if (query.isPending) return <p>Loading subscription plans…</p>;
  if (query.isError) return <div role="alert"><p>{query.error.message}</p><button className="button secondary" onClick={() => void query.refetch()}>Retry</button></div>;
  const allPlans = draft || query.data?.plans || [];
  const paid=!admin&&Boolean(subscription.data?.paidUntil&&['active','grace'].includes(subscription.data.status));
  const plans=paid?allPlans.filter(p=>p.id===subscription.data?.planId||p.monthly>Number(subscription.data?.amount||0)).map(p=>p.id===subscription.data?.planId?{...p,monthly:subscription.data?.amount||p.monthly}:p):allPlans;
  const update = (index: number, patch: Partial<Plan>) => { setNotice(''); setDraft(plans.map((plan, i) => i === index ? { ...plan, ...patch } : plan)); };
  return <div style={{ textAlign: 'left' }}>
    <h2 id={admin ? undefined : 'subscription-title'}>{admin ? 'Merchant subscription plans' : 'Choose your monthly plan'}</h2>
    <p style={{ color: 'var(--muted)' }}>Monthly prices include tax.</p>
    {!admin && <SubscriptionAccount/>}
    <div style={{ display: 'grid', gap: 14 }}>
      {plans.map((plan, index) => <section key={plan.id} style={{ border: '1px solid var(--border)', borderRadius: 16, padding: 18, minWidth: 0 }}>
        {admin ? <div className="settings-fields">
          <label>Plan name<input value={plan.name} onChange={e => update(index, { name: e.target.value })}/></label>
          <label>Monthly price including tax (₹)<input type="number" min="1" step="0.01" value={plan.monthly} onChange={e => update(index, { monthly: Number(e.target.value) })}/></label>
          <label>Benefits (one per line)<textarea rows={4} value={plan.benefits.join('\n')} onChange={e => update(index, { benefits: e.target.value.split('\n') })}/></label>
          <label>Eligible categories (comma separated; leave blank for all)<input value={plan.categories.join(',')} onChange={e => update(index, { categories: e.target.value.split(',') })}/></label>
          <label>Razorpay payment link (optional)<input type="url" value={plan.paymentUrl} onChange={e => update(index, { paymentUrl: e.target.value })}/></label>
          <fieldset><legend>Features unlocked by this plan</legend>{['crm','sales','promotions','coupons','reports','automation'].map(feature=><label key={feature}><input type="checkbox" checked={Boolean(plan.features?.includes(feature))} onChange={e=>update(index,{features:e.target.checked?[...(plan.features||[]),feature]:(plan.features||[]).filter(f=>f!==feature)})}/>{feature}</label>)}</fieldset>
          <label><input type="checkbox" checked={plan.active} onChange={e => update(index, { active: e.target.checked })}/> Show this plan</label>
        </div> : <>
          <strong style={{ fontSize: 17 }}>{plan.name}</strong>
          <p style={{ margin: '12px 0' }}><strong style={{ fontSize: 32 }}>₹{plan.monthly.toLocaleString('en-IN')}</strong><span style={{ color: 'var(--muted)' }}> / month</span></p>
          {plan.benefits.length ? <ul style={{ paddingLeft: 20, lineHeight: 1.8 }}>{plan.benefits.map((benefit, i) => <li key={i}>{benefit}</li>)}</ul> : <p style={{ color: 'var(--muted)', fontSize: 13 }}>Plan benefits will be announced soon.</p>}
          <SubscriptionPayButton plan={plan}/>
        </>}
      </section>)}
    </div>
    {!plans.length && <p>No subscription plans are currently available.</p>}
    {admin && <><p>Feature access applies to new subscriptions and scheduled plan changes. Points and advertising allowances are configured separately. Existing subscriptions retain their agreed price and features.</p><button className="button primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save subscription plans'}</button>{save.isError && <p role="alert">{save.error.message}</p>}{notice && <p role="status">{notice}</p>}</>}
  </div>;
}
