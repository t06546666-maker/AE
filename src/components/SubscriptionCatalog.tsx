import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api';
import { SubscriptionPayButton, SubscriptionAccount, useMerchantSubscription } from './MerchantSubscription';
import { Check, ShieldCheck, ChevronDown } from 'lucide-react';
import './subscription-plans.css';

type Plan = { id: string; name: string; monthly: number; active: boolean; benefits: string[]; categories: string[]; paymentUrl: string; features?: string[] };
type Catalog = { plans: Plan[] };

export function SubscriptionCatalog({ admin = false, onDone }: { admin?: boolean; puc?: boolean; onDone?:()=>void }) {
  const client = useQueryClient();
  const subscription=useMerchantSubscription(!admin);
  const query = useQuery({ queryKey: ['subscription-catalog', admin], queryFn: ({ signal }) => apiFetch<Catalog>('/api/subscription-catalog', { signal }), staleTime: 0, refetchOnMount: 'always' });
  const [draft, setDraft] = useState<Plan[] | null>(null);
  const [notice, setNotice] = useState('');
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [expandedId,setExpandedId]=useState<string|null>(null);
  const save = useMutation({ mutationFn: () => apiFetch<Catalog>('/api/subscription-catalog', { method: 'PUT', body: JSON.stringify({ plans: draft || query.data?.plans }) }), onSuccess: () => { setNotice('Plans saved. Merchants will see the changes when they reopen Subscription.'); setDraft(null); void client.invalidateQueries({ queryKey: ['subscription-catalog'] }); } });
  if (query.isPending) return <p>Loading subscription plans…</p>;
  if (query.isError) return <div role="alert"><p>{query.error.message}</p><button className="button secondary" onClick={() => void query.refetch()}>Retry</button></div>;
  const allPlans = draft || query.data?.plans || [];
  const paid=!admin&&Boolean(subscription.data?.paidUntil&&['active','grace'].includes(subscription.data.status));
  const plans=paid?allPlans.filter(p=>p.id===subscription.data?.planId||p.monthly>Number(subscription.data?.amount||0)).map(p=>p.id===subscription.data?.planId?{...p,monthly:subscription.data?.amount||p.monthly}:p):allPlans;
  const update = (index: number, patch: Partial<Plan>) => { setNotice(''); setDraft(plans.map((plan, i) => i === index ? { ...plan, ...patch } : plan)); };
  const selected=plans.find(p=>p.id===selectedId)||plans.find(p=>p.id===subscription.data?.planId)||plans[0];
  const currentPlan=paid?allPlans.find(p=>p.id===subscription.data?.planId):undefined;
  const details=(plan:Plan)=><div className="ae-plan-benefits" id={'ae-plan-details-'+plan.id}><h3>{plan.name} plan details</h3>{plan.benefits.filter(b=>b.trim()).length?<ul>{plan.benefits.filter(b=>b.trim()).map((b,i)=><li key={i}><Check size={16}/><span>{b}</span></li>)}</ul>:<p>Details will be added by AE.</p>}</div>;
  const viewMore=(plan:Plan)=><button type="button" className="ae-plan-view-more" aria-expanded={expandedId===plan.id} aria-controls={'ae-plan-details-'+plan.id} onClick={()=>setExpandedId(expandedId===plan.id?null:plan.id)}>{expandedId===plan.id?'View less':'View more'}<ChevronDown size={13} aria-hidden="true"/></button>;
  if(!admin)return <div className="ae-plans">
    <header className="ae-plans-heading"><span className="ae-plans-eyebrow">AE</span><h2 id="subscription-title">{paid?'Your subscription':'Choose your monthly plan'}</h2>{!paid&&<p>All monthly prices include tax.</p>}</header>
    <SubscriptionAccount>{currentPlan&&<>{viewMore(currentPlan)}{expandedId===currentPlan.id&&details(currentPlan)}</>}</SubscriptionAccount>
    {paid&&plans.some(p=>p.id!==subscription.data?.planId)&&<h3 className="ae-plan-upgrades">Available upgrades</h3>}
    <div className="ae-plan-options" role="group" aria-label="Choose a subscription plan">
      {plans.filter(p=>!paid||p.id!==subscription.data?.planId).map(plan=><section key={plan.id} className={'ae-plan-option'+(selected?.id===plan.id?' is-selected':'')}>
        <button type="button" className="ae-plan-select" aria-label={'Select '+plan.name+' plan'} aria-pressed={selected?.id===plan.id} onClick={()=>setSelectedId(plan.id)}>
          <span className="ae-plan-option-main"><span className="ae-plan-check" aria-hidden="true">{selected?.id===plan.id&&<Check size={14}/>}</span><strong>{plan.name}</strong></span>
          <span className="ae-plan-price"><strong>₹{plan.monthly.toLocaleString('en-IN')}</strong><small>/ month</small></span>
        </button>
        {viewMore(plan)}{expandedId===plan.id&&details(plan)}
      </section>)}
    </div>
    {selected&&(!paid||selected.id!==subscription.data?.planId)&&<section className="ae-plan-details" aria-label={selected.name+' payment'}>
      <div className="ae-plan-payment"><span>{selected.name}<small>₹{selected.monthly.toLocaleString('en-IN')} / month · tax included</small></span><SubscriptionPayButton plan={selected}/></div>
      <p className="ae-plan-security"><ShieldCheck size={15}/> Secure AutoPay authorization with Razorpay</p>
    </section>}
    {paid&&onDone&&<button type="button" className="button primary ae-plan-done" onClick={onDone}>Done</button>}
    {!plans.length&&<p>No subscription plans are currently available.</p>}
  </div>;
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
