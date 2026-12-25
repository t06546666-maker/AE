import './shop-coupons.css';
import {AdminCampaignDiscounts} from './AdminCampaignDiscounts';
import {AdminManualCoupons} from './ManualCoupons';
import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Ticket, Search, CheckCircle2, AlertCircle, Loader2, Gift, Plus, Minus, Store, Check, X } from 'lucide-react';
import { apiFetch } from '../api';
import { PageHeader, LoadingState, EmptyState } from './Common';
import { formatCurrency } from '../utils';

type Shop = { merchantId: string; name?: string; limit: number; issued?: number };

function CouponShopPicker({kind,title,description,merchants,selected,onChange,busy}:{kind:'purchase'|'redemption';title:string;description:string;merchants:{id:string;name:string}[];selected:Shop[];onChange:(rows:Shop[])=>void;busy:boolean}){
 const [search,setSearch]=useState(''),[selectedOnly,setSelectedOnly]=useState(false);
 const visible=merchants.filter(m=>m.name.toLowerCase().includes(search.trim().toLowerCase())&&(!selectedOnly||selected.some(s=>s.merchantId===m.id)));
 const quantity=(id:string,limit:number)=>onChange(selected.map(s=>s.merchantId===id?{...s,limit}:s));
 const toggle=(merchant:{id:string;name:string})=>onChange(selected.some(s=>s.merchantId===merchant.id)?selected.filter(s=>s.merchantId!==merchant.id):[...selected,{merchantId:merchant.id,name:merchant.name,limit:10,issued:0}]);
 return <section className="panel ac-picker" aria-label={title}>
  <div className="ac-section-heading"><div><span className="ac-eyebrow">{kind==='purchase'?'01 · COUPON TRIGGER':'02 · COUPON REDEMPTION'}</span><h2>{title}</h2><p className="ac-picker-description">{description}</p></div><span className="ac-count">{selected.length} selected</span></div>
  <label className="ac-find"><Search size={19}/><input aria-label={'Search '+title.toLowerCase()} value={search} disabled={busy} onChange={e=>setSearch(e.target.value)} placeholder="Search by shop name"/>{search&&<button type="button" disabled={busy} aria-label={'Clear '+kind+' search'} onClick={()=>setSearch('')}><X size={17}/></button>}</label>
  <div className="ac-filter-tabs" role="group" aria-label={title+' filter'}><button aria-pressed={!selectedOnly} onClick={()=>setSelectedOnly(false)}>All shops <span>{merchants.length}</span></button><button aria-pressed={selectedOnly} onClick={()=>setSelectedOnly(true)}>Selected <span>{selected.length}</span></button></div>
  <fieldset disabled={busy} className="ac-shop-cards">{visible.map(m=>{const row=selected.find(s=>s.merchantId===m.id);return <article className={'ac-shop-card '+(row?'is-selected':'')} key={m.id}>
   <button type="button" className="ac-card-select" aria-pressed={!!row} disabled={!!row?.issued} onClick={()=>toggle(m)}><span className="ac-store-avatar"><Store size={21}/></span><span className="ac-card-name">{m.name}<small>{row?(row.issued?'Selected · coupons already issued':'Selected'):(kind==='purchase'?'Purchases here can trigger a coupon':'Coupons can be used here')}</small></span><span className="ac-checkmark">{row?<Check size={16}/>:<Plus size={16}/>}</span></button>
   {row&&<div className="ac-card-allocation"><label htmlFor={kind+'-qty-'+m.id}>{kind==='purchase'?'Trigger allowance':'Coupon stock'}<small>{row.issued||0} issued · {Math.max(0,row.limit-(row.issued||0))||0} remaining</small></label><div className="ac-stepper"><button type="button" aria-label={'Fewer '+kind+' coupons for '+m.name} disabled={row.limit<=Math.max(1,row.issued||0)} onClick={()=>quantity(m.id,row.limit-1)}><Minus size={15}/></button><input id={kind+'-qty-'+m.id} aria-label={title+' quantity for '+m.name} type="number" min={Math.max(1,row.issued||0)} max={10000} step={1} value={row.limit} onChange={e=>quantity(m.id,Number(e.target.value))}/><button type="button" aria-label={'More '+kind+' coupons for '+m.name} disabled={row.limit>=10000} onClick={()=>quantity(m.id,row.limit+1)}><Plus size={15}/></button></div></div>}
  </article>;})}{!visible.length&&<div className="ac-no-shops"><Store size={32}/><h3>{selectedOnly?'No selected shops':'No shops found'}</h3><p>{selectedOnly?'Choose shops from the All shops tab.':'Try another shop name.'}</p></div>}</fieldset>
 </section>;
}

export function AdminShopCoupons(){
 const visibility=useQuery({queryKey:['admin-coupon-visibility'],queryFn:()=>apiFetch<{visible:boolean}>('/api/admin/coupon-visibility')});
 const toggleVisibility=useMutation({mutationFn:(visible:boolean)=>apiFetch<{visible:boolean}>('/api/admin/coupon-visibility',{method:'PUT',body:JSON.stringify({visible})}),onSuccess:()=>{void visibility.refetch();}});
 const query=useQuery({queryKey:['shop-coupon-settings'],queryFn:({signal})=>apiFetch<{settings:{active:boolean;qualifyingPurchaseNumber?:number;reward?:{mode:'fixed'|'random';amount:number;min:number;max:number};shops:Shop[];triggerShops?:Shop[];configurationReady?:boolean;issuanceEnabled?:boolean};merchants:{id:string;name:string}[]}>('/api/admin/shop-coupons',{signal}),refetchOnWindowFocus:false});
 const [purchaseNumber,setPurchaseNumber]=useState(1);
 const [reward,setReward]=useState<{mode:'fixed'|'random';amount:number;min:number;max:number}>({mode:'fixed',amount:100,min:0,max:200});
 const [shops,setShops]=useState<Shop[]>([]),[triggerShops,setTriggerShops]=useState<Shop[]>([]),[active,setActive]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{if(query.data){setShops(query.data.settings.shops);setTriggerShops(query.data.settings.triggerShops||[]);setActive(query.data.settings.active);setPurchaseNumber(query.data.settings.qualifyingPurchaseNumber??1);setReward(query.data.settings.reward||{mode:'fixed',amount:100,min:0,max:200});}},[query.data]);
 const save=useMutation({mutationFn:()=>apiFetch('/api/admin/shop-coupons',{method:'PUT',body:JSON.stringify({shops:shops.map(({merchantId,limit})=>({merchantId,limit})),triggerShops:triggerShops.map(({merchantId,limit})=>({merchantId,limit})),active,reward,qualifyingPurchaseNumber:purchaseNumber})}),onSuccess:()=>{setMessage('Purchase shops and redemption shops saved.');void query.refetch();}});
 const merchants=query.data?.merchants||[],total=shops.reduce((n,s)=>n+s.limit,0),issued=shops.reduce((n,s)=>n+(s.issued||0),0),allowance=triggerShops.reduce((n,s)=>n+s.limit,0);
 const invalidReward=(reward.mode==='fixed'?[reward.amount]:[reward.min,reward.max]).some(n=>!Number.isInteger(n)||n<0||n>100000)||(reward.mode==='random'&&reward.min>reward.max);
 const invalid=!Number.isInteger(purchaseNumber)||purchaseNumber<1||purchaseNumber>10000||invalidReward||[...shops,...triggerShops].some(s=>!Number.isInteger(s.limit)||s.limit<Math.max(1,s.issued||0)||s.limit>10000)||shops.length>100||triggerShops.length>100;
 const uncovered=triggerShops.filter(t=>!shops.some(s=>s.merchantId!==t.merchantId));
 const ready=triggerShops.length>0&&uncovered.length===0;
 const busy=save.isPending||query.isPending||query.isError;
 const name=(shop:Shop)=>shop.name||merchants.find(m=>m.id===shop.merchantId)?.name||'Shop';
 return <main className="ac-coupons ac-admin">
  <header className="ac-title"><span className="ac-icon"><Gift/></span><div><h1>Coupon campaign</h1><p>Choose where customers earn coupons and where they can use them.</p></div><span className={'ac-status '+(query.data?.settings.issuanceEnabled?'ac-live':'')}>{query.data?.settings.issuanceEnabled?'Active':query.data?.settings.active?'Setup needed':'Inactive'}</span></header>
  <section className="panel" style={{padding:20,marginBottom:20}}><label className="ac-activation"><span><strong>Show coupon features</strong><small>Show My Coupons, scratch popup and checkout coupon redemption. Other app screens stay unchanged. Supported apps refresh within 30 seconds.</small></span><input type="checkbox" role="switch" aria-label="Show coupon features" checked={visibility.data?.visible===true} disabled={visibility.isPending||visibility.isError||toggleVisibility.isPending} onChange={e=>toggleVisibility.mutate(e.target.checked)}/></label>{(visibility.isError||toggleVisibility.isError)&&<p role="alert">Could not update coupon visibility. Please retry.</p>}</section>
  <AdminCampaignDiscounts/>
  <AdminManualCoupons merchants={merchants}/>
  <div className="ac-rules"><span>{reward.mode==='fixed'?`Automatic coupon: ₹${reward.amount}`:`Automatic coupon: ₹${reward.min}–₹${reward.max}`}</span><span>Once from completed campaign purchase #{purchaseNumber}</span><span>Valid for 7 days</span><span>Never at the purchase shop</span></div>
  <div className="ac-campaign-layout"><div className="ac-picker-sections">
   {query.isPending?<section className="panel ac-picker"><p role="status">Loading shops…</p></section>:query.isError?<section className="panel ac-picker"><p role="alert">{query.error.message}</p><button className="button secondary" onClick={()=>void query.refetch()}>Retry</button></section>:<>
    <CouponShopPicker kind="purchase" title="Purchase shops" description="Only completed purchases at these shops trigger a coupon. Set each shop’s maximum allowance." merchants={merchants} selected={triggerShops} onChange={rows=>{setTriggerShops(rows);setMessage('');}} busy={busy}/>
    <CouponShopPicker kind="redemption" title="Redemption shops" description="Coupons are assigned from these shops while stock lasts. The purchase shop is always excluded." merchants={merchants} selected={shops} onChange={rows=>{setShops(rows);setMessage('');}} busy={busy}/>
   </>}
  </div><aside className="ac-campaign-side"><section className="panel ac-allocation"><span className="ac-eyebrow">03 · CAMPAIGN SUMMARY</span><h2>Your allocation</h2><label>Qualifying purchase number<input aria-label="Qualifying purchase number" type="number" min="1" max="10000" step="1" disabled={busy} value={Number.isNaN(purchaseNumber)?'':purchaseNumber} onChange={e=>setPurchaseNumber(e.target.value===''?NaN:Number(e.target.value))}/></label>{(!Number.isInteger(purchaseNumber)||purchaseNumber<1||purchaseNumber>10000)&&<p role="alert">Enter a whole purchase number from 1 to 10,000.</p>}<p>1 = first purchase, 5 = fifth, 6 = sixth. Count newly completed purchases across the active selected purchase shops; older rows are not imported. One automatic coupon per customer; existing coupons stay unchanged. Future rule changes work without an app update.</p><label>Coupon value<select value={reward.mode} disabled={busy} onChange={e=>setReward({...reward,mode:e.target.value as 'fixed'|'random'})}><option value="fixed">Fixed amount</option><option value="random">Random whole-rupee range</option></select></label>{(reward.mode==='fixed'?['amount'] as const:['min','max'] as const).map(key=><label key={key}>{key==='amount'?'Amount ₹':key==='min'?'Minimum ₹':'Maximum ₹'}<input type="number" min="0" max="100000" step="1" disabled={busy} value={Number.isNaN(reward[key])?'':reward[key]} onChange={e=>setReward({...reward,[key]:e.target.value===''?NaN:Number(e.target.value)})}/></label>)}<p>New coupons use this rule. Each value is picked once; existing coupons keep their amount. ₹0 is allowed in a random range.</p><div className="ac-allocation-total"><strong>{Number.isFinite(total)?total:0}</strong><span>redemption coupons</span></div>
   <div className="ac-totals-row"><span>Purchase shops</span><strong>{triggerShops.length}</strong></div><div className="ac-totals-row"><span>Purchase allowance</span><strong>{Number.isFinite(allowance)?allowance:0}</strong></div><div className="ac-totals-row"><span>Redemption shops</span><strong>{shops.length}</strong></div><div className="ac-totals-row"><span>Already issued</span><strong>{issued}</strong></div><div className="ac-totals-row"><span>Redemption stock remaining</span><strong>{Math.max(0,total-issued)||0}</strong></div>
   <div className="ac-selection-summary"><h3>Purchase shops</h3>{triggerShops.length?triggerShops.map(s=><div key={s.merchantId}><span>{name(s)}</span><strong>{s.limit}</strong></div>):<p>None selected</p>}<h3>Redeem at</h3>{shops.length?shops.map(s=><div key={s.merchantId}><span>{name(s)}</span><strong>{s.limit}</strong></div>):<p>None selected</p>}</div>
   <p className="ac-picker-description">Example: buy at AE → receive a Buy Chicken coupon → redeem only at Buy Chicken. The destination is assigned when the coupon is issued.</p>
   <label className="ac-activation"><span><strong>Campaign active</strong><small>Issue new coupons using these selections. Existing coupons keep their assigned shop.</small></span><input type="checkbox" role="switch" checked={active} onChange={e=>{setActive(e.target.checked);setMessage('');}} disabled={busy}/></label>
   {active&&!ready&&!query.isPending&&!query.isError&&<p role="alert" className="form-error">{!triggerShops.length?'Select at least one purchase shop.':'Select a different redemption shop for: '+uncovered.map(name).join(', ')+'.'}</p>}
   <button className="button primary ac-save-button" disabled={busy||invalid||(active&&!ready)} onClick={()=>save.mutate()}>{save.isPending?'Saving…':'Save campaign'}</button>
   {invalid&&<p role="alert" className="form-error">Select up to 100 shops per section. Quantities must be whole numbers between the issued count (at least 1) and 10,000.</p>}{save.isError&&<p role="alert" className="form-error">{save.error.message}</p>}{message&&<p role="status" className="ac-saved"><CheckCircle2 size={17}/>{message}</p>}
  </section></aside></div>
 </main>;
}

export function CustomerShopCoupon() {
  const q = useQuery({
    queryKey: ['my-shop-coupon'],
    queryFn: () =>
      apiFetch<{
        coupon: null | { value: number; merchantName: string; status: string; code: string };
      }>('/api/customer/shop-coupon'),
    retry: false
  });
  const c = q.data?.coupon;

  return (
    <section className="mx-5 mt-5 rounded-3xl border border-blue-100 bg-white p-5 shadow-sm">
      <h2 className="text-xl font-bold">My Coupon</h2>
      {q.isPending ? (
        <p>Checking available coupons…</p>
      ) : q.error ? (
        <p role="alert">{(q.error as Error).message}</p>
      ) : c ? (
        <>
          <strong className="text-3xl text-emerald-600">₹{c.value} OFF</strong>
          <p className="font-semibold text-gray-800">{c.merchantName} only</p>
          <p className="text-xs text-gray-500">Status: {c.status}</p>
          {c.status === 'available' && (
            <>
              <p className="text-sm text-gray-600 mt-2">
                Show this code to the merchant at checkout for a bill of ₹{Math.max(1,c.value)} or more:
              </p>
              <code style={{ overflowWrap: 'anywhere', userSelect: 'all', fontSize: 13, background: '#f1f5f9', padding: '4px 8px', borderRadius: 6, display: 'inline-block', marginTop: 4 }}>
                {c.code}
              </code>
            </>
          )}
        </>
      ) : (
        <p className="text-sm text-gray-500">
          No coupon yet. Coupons are available after a purchase at participating shops, while quantities last.
        </p>
      )}
    </section>
  );
}

export function MerchantShopCoupons() {
  const [code, setCode] = useState('');
  const [billAmount, setBill] = useState('');

  const redeem = useMutation({
    mutationFn: () =>
      apiFetch<{ discount: number; amountPayable: number }>('/api/merchant/shop-coupons/redeem', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim(), billAmount: Number(billAmount) })
      })
  });

  const bill = parseFloat(billAmount);
  const validBill = Number.isFinite(bill) && bill >= 1;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!validBill || !code.trim() || redeem.isPending) return;
    if (window.confirm(`Redeem this coupon against the ₹${bill.toFixed(2)} bill? The saved coupon value will be applied.`)) {
      redeem.mutate();
    }
  }

  return (
    <>
      <PageHeader
        title="Redeem Shop Coupon"
        subtitle="Apply the coupon’s saved value at its assigned shop. The bill must cover the coupon value."
      />

      <section className="panel" style={{ maxWidth: 520, margin: '0 auto' }}>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>Customer Coupon Code</span>
            <input
              required
              placeholder="e.g. 32-character code"
              value={code}
              onChange={e => setCode(e.target.value.toLowerCase())}
              style={{ fontFamily: 'monospace', letterSpacing: '0.04em', fontSize: 13 }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>Bill Amount (₹)</span>
            <input
              required
              type="number"
              min="1"
              step="any"
              placeholder="Bill amount"
              value={billAmount}
              onChange={e => setBill(e.target.value)}
            />
          </label>


          <button
            type="submit"
            className="button primary"
            disabled={!validBill || !code.trim() || redeem.isPending}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, height: 42 }}
          >
            {redeem.isPending ? <Loader2 size={16} className="spin" /> : <Ticket size={16} />}
            Confirm Coupon Discount
          </button>

          {redeem.error && (
            <div className="tag danger" style={{ padding: 10, borderRadius: 8 }}>
              <AlertCircle size={15} style={{ marginRight: 6, verticalAlign: 'middle' }} />
              {(redeem.error as Error).message}
            </div>
          )}

          {redeem.data && (
            <div className="tag success" style={{ padding: 12, borderRadius: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                <CheckCircle2 size={16} /> Coupon Redeemed Successfully!
              </div>
              <div style={{ fontSize: 12 }}>
                Discount applied: {formatCurrency(redeem.data.discount)} · Customer pays: {formatCurrency(redeem.data.amountPayable)}
              </div>
            </div>
          )}
        </form>
      </section>
    </>
  );
}
