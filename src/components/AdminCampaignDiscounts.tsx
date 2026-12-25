import {useEffect,useState} from 'react';
import {useMutation,useQuery} from '@tanstack/react-query';
import {apiFetch} from '../api';
type Shop={merchantId:string;name?:string;enabled:boolean;amount:number};
export function AdminCampaignDiscounts(){
 const q=useQuery({queryKey:['admin-campaign-discounts'],queryFn:()=>apiFetch<{settings:{enabled:boolean;revision:number;shops:Shop[]};merchants:{id:string;name:string}[]}>('/api/admin/campaign-discounts'),refetchOnWindowFocus:false});
 const [enabled,setEnabled]=useState(false),[shops,setShops]=useState<Shop[]>([]),[search,setSearch]=useState(''),[revision,setRevision]=useState(0),[saved,setSaved]=useState(false);
 useEffect(()=>{if(q.data){setEnabled(q.data.settings.enabled);setShops(q.data.settings.shops);setRevision(q.data.settings.revision);}},[q.data]);
 const save=useMutation({mutationFn:()=>apiFetch('/api/admin/campaign-discounts',{method:'PUT',body:JSON.stringify({enabled,revision,shops})}),onSuccess:()=>{setSaved(true);void q.refetch();}});
 const busy=q.isPending||q.isError||save.isPending,invalid=shops.some(s=>!Number.isFinite(s.amount)||s.amount<0||s.amount>100000||Math.abs(s.amount*100-Math.round(s.amount*100))>0.00001);
 return <section className="panel ac-picker" style={{marginBottom:24}} aria-label="Fixed campaign discounts"><h2>Fixed campaign discounts</h2><p>Give an extra rupee discount at selected shops on every checkout. Shop discounts and coupons remain separate. AE funds this extra discount. Merchant sales exclude only shop discounts and coupons; the AE contribution is recorded separately from the customer payment.</p>
 <label className="ac-activation"><span><strong>Campaign discounts active</strong><small>Applies to completed checkouts at enabled shops.</small></span><input type="checkbox" checked={enabled} disabled={busy} onChange={e=>{setEnabled(e.target.checked);setSaved(false);}}/></label>
 <input placeholder="Search shops for campaign discount" aria-label="Search campaign shops" value={search} onChange={e=>setSearch(e.target.value)}/>
 {q.isError&&<p role="alert">{q.error.message} <button onClick={()=>void q.refetch()}>Retry</button></p>}
 <div style={{maxHeight:360,overflowY:'auto'}}>{(q.data?.merchants||[]).filter(m=>m.name.toLowerCase().includes(search.toLowerCase())).map(m=>{const s=shops.find(s=>s.merchantId===m.id);return <div key={m.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,padding:'12px 0',borderBottom:'1px solid #e2e8f0'}}><label><input type="checkbox" checked={s?.enabled===true} disabled={busy} onChange={e=>{setShops(s?shops.map(row=>row.merchantId===m.id?{...row,enabled:e.target.checked}:row):[...shops,{merchantId:m.id,name:m.name,enabled:e.target.checked,amount:0}]);setSaved(false);}}/> {m.name}</label>{s&&<label>Discount ₹ <input aria-label={'Campaign discount for '+m.name} type="number" min="0" max="100000" step="0.01" disabled={busy} value={Number.isNaN(s.amount)?'':s.amount} onChange={e=>{setShops(shops.map(row=>row.merchantId===m.id?{...row,amount:e.target.value===''?NaN:Number(e.target.value)}:row));setSaved(false);}} style={{width:110}}/></label>}</div>;})}</div>
 <p>Discounts are capped at the bill remaining after the shop discount. A checkout can never become negative.</p><button className="button primary" disabled={busy||invalid} onClick={()=>save.mutate()}>{save.isPending?'Saving…':'Save fixed discounts'}</button>{save.isError&&<p role="alert">{save.error.message}</p>}{saved&&<p role="status">Campaign discounts saved.</p>}
 </section>;
}
