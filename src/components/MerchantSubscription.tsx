import { Capacitor } from '@capacitor/core';
import { useState, useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api';
import type { UserProfile } from '../types';
export type SubscriptionStatus = { status: string; locked: boolean; enforcementEnabled: boolean; paidUntil: number | null; trialUntil: number; graceUntil: number | null; planId: string | null; planName: string | null; amount: number | null; subscriptionId: string | null; autopayAvailable: boolean; paymentMode: 'test'|'live'; providerStatus?: string | null; cancelAtEnd: boolean; pendingPlan: { planName: string } | null; legacy: boolean };
export function useMerchantSubscription(enabled = true) { return useQuery({ queryKey: ['merchant-subscription'], enabled, queryFn: ({ signal }) => apiFetch<SubscriptionStatus>('/api/merchant/subscription',{signal}), staleTime: 0, refetchOnMount: 'always', refetchInterval: 30000 }); }
let checkoutScript: Promise<void> | undefined;
async function loadCheckout() {
  if((window as any).Razorpay)return;
  await (checkoutScript ||= new Promise<void>((resolve,reject)=>{const script=document.createElement('script');script.src='https://checkout.razorpay.com/v1/checkout.js';script.onload=()=>resolve();script.onerror=()=>{checkoutScript=undefined;script.remove();reject(Error('Could not load secure payment. Please retry.'));};document.head.append(script);}));
}
export function SubscriptionPayButton({plan}:{plan:{id:string;name:string;monthly:number}}) {
  const q=useMerchantSubscription(),client=useQueryClient();const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const active=Boolean(q.data?.paidUntil&&['active','grace'].includes(q.data.status));
  const current=active&&q.data?.planId===plan.id;
  async function subscribe(){
    if(busy||!q.data?.autopayAvailable)return;setBusy(true);setNotice('');
    try {
      const body=JSON.stringify({planId:plan.id,expectedAmount:plan.monthly,expectedName:plan.name});
      if(active){await apiFetch('/api/merchant/subscription/change',{method:'POST',body});setNotice('Plan change scheduled for your next renewal.');}
      else {
        await loadCheckout();
        const result=await apiFetch<{key:string;subscription:{id:string;planName:string;amount:number;name:string}}>('/api/merchant/subscription',{method:'POST',body});
        await new Promise<void>((resolve,reject)=>{const checkout=new (window as any).Razorpay({key:result.key,subscription_id:result.subscription.id,webview_intent:Capacitor.getPlatform()==='android',name:'Affiliate AE',description:`${result.subscription.planName} · ₹${result.subscription.amount}/month`,prefill:{name:result.subscription.name},theme:{color:'#3158f5'},handler:()=>resolve(),modal:{ondismiss:()=>reject(Error('AutoPay setup was closed. You can resume or cancel the pending setup.'))}});checkout.on('payment.failed',()=>reject(Error('Payment authorization failed. Please retry.')));checkout.open();});
        setNotice('Authorization received. Access updates after Razorpay confirms the captured payment.');
      }
    }catch(e){setNotice((e as Error).message);}
    finally{setBusy(false);void client.invalidateQueries({queryKey:['merchant-subscription']});void client.invalidateQueries({queryKey:['puc-subscription']});}
  }
  return <>{q.data?.paymentMode==='test'&&<p>Test payment mode — no real charges.</p>}<button type="button" className="button primary" disabled={busy||q.isPending||q.isError||!q.data?.autopayAvailable||current||Boolean(active&&q.data?.legacy)} onClick={()=>void subscribe()}>{busy?'Opening…':current?'Current plan':active?'Update plan':`Continue with ${plan.name}`}</button>{q.isError&&<p role="alert">{q.error.message}</p>}{q.data&&!q.data.autopayAvailable&&<p>Payment setup is not available yet.</p>}{notice&&<p role="status">{notice}</p>}</>;
}
export function SubscriptionAccount({children}:{children?:ReactNode}={}) {
  const q=useMerchantSubscription(),client=useQueryClient();const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  if(!q.data)return q.isError?<p role="alert">{q.error.message}</p>:<p>Loading subscription status…</p>;
  const s=q.data,paid=Boolean(s.paidUntil&&['active','grace'].includes(s.status)),pending=!paid&&Boolean(s.subscriptionId&&['created','authenticated'].includes(s.providerStatus||''));
  async function cancelPending(){setBusy(true);try{await apiFetch('/api/merchant/subscription/cancel',{method:'POST',body:'{}'});setNotice('Unfinished payment setup cancelled. You can choose a plan.');}catch(e){setNotice((e as Error).message);}finally{setBusy(false);void client.invalidateQueries({queryKey:['merchant-subscription']});}}
  if(!paid&&!pending)return null;
  return <section className={'ae-plan-account'+(paid?' is-paid':'')}>{paid?<><div className="ae-plan-active-heading"><strong>{s.planName||'Subscription'} plan</strong><span className={'ae-plan-active-badge'+(s.status==='grace'?' is-grace':'')}>{s.status==='grace'?'Renewal pending':'✓ Active'}</span></div><p className="ae-plan-active-price">₹{s.amount}<span> / month</span></p><p>{s.cancelAtEnd?'AutoPay stopped':s.providerStatus==='active'?'AutoPay enabled':'Payment confirmed'}</p>{children}<dl className="ae-plan-renewal"><div><dt>{s.cancelAtEnd?'Access until':s.status==='grace'?'Paid period ended':'Next renewal'}</dt><dd>{new Date(s.paidUntil!).toLocaleDateString('en-IN',{day:'numeric',month:'long',year:'numeric'})}</dd></div><div><dt>Monthly amount</dt><dd>₹{s.amount} · tax included</dd></div></dl>{s.legacy&&<p>Your existing mandate retains its agreed price.</p>}{s.pendingPlan&&<p>Next renewal: {s.pendingPlan.planName}</p>}{s.cancelAtEnd&&<p>Future renewals are stopped. Your paid access continues until its end date.</p>}</>:<><strong>Payment setup incomplete</strong><p>Payment has not been confirmed. Continue with your plan or cancel this unfinished setup.</p><button type="button" className="button secondary" disabled={busy} onClick={()=>void cancelPending()}>{busy?'Cancelling…':'Cancel unfinished setup'}</button></>}{notice&&<p role="status">{notice}</p>}</section>;
}
export function MerchantSubscriptionGate({user,onLogout,children,renewal}:{user:UserProfile;onLogout:()=>void;children:ReactNode;renewal:ReactNode}) {
  const q=useMerchantSubscription(user.role==='merchant');const client=useQueryClient();
  useEffect(()=>{const refresh=()=>{void client.invalidateQueries({queryKey:['merchant-subscription']});};window.addEventListener('ae:subscription-required',refresh);return()=>window.removeEventListener('ae:subscription-required',refresh);},[client]);
  if(user.role!=='merchant'||!q.data?.locked)return <>{children}</>;
  return <main style={{maxWidth:600,margin:'32px auto',padding:20}}><h1>Renew your subscription</h1><p>Your records are saved. Choose a plan to restore access.</p>{renewal}<p><a href="mailto:info@affiliateinnovations.co.in">Contact AE support</a></p><button className="button secondary" onClick={onLogout}>Sign out</button></main>;
}
