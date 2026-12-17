import {useEffect,useState,type ReactNode} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Capacitor} from '@capacitor/core';
import {App} from '@capacitor/app';
import {apiFetch} from '../api';
import type {UserProfile} from '../types';
export type UpdateRule={enabled:boolean;minimumVersionCode:number;message:string};
export type UpdatePolicy={customer:UpdateRule;merchant:UpdateRule};
export type UpdateResponse={policy:UpdatePolicy;storeUrl:string};
export function AppUpdateGate({user,children,onLogout}:{user:UserProfile;children:ReactNode;onLogout:()=>void}){
 const native=Capacitor.getPlatform()==='android',target=native&&['customer','merchant'].includes(user.role);
 const [build,setBuild]=useState<number|null>(null);
 useEffect(()=>{if(target)App.getInfo().then(info=>setBuild(Number(info.build))).catch(()=>{});},[target]);
 const q=useQuery({queryKey:['android-update-policy',user.id,user.role],enabled:target,queryFn:()=>apiFetch<UpdateResponse>('/api/app-update-policy'),refetchInterval:60000,refetchOnWindowFocus:true,retry:1});
 useEffect(()=>{if(!target)return;let handle:{remove:()=>Promise<void>}|undefined;const promise=App.addListener('appStateChange',state=>{if(state.isActive)void q.refetch();});promise.then(h=>handle=h);return()=>{if(handle)void handle.remove();else void promise.then(h=>h.remove());};},[target]);
 const rule=target?q.data?.policy[user.role as keyof UpdatePolicy]:undefined;
 if(!rule?.enabled||build===null||!Number.isSafeInteger(build)||build>=rule.minimumVersionCode)return <>{children}</>;
 return <main style={{minHeight:'100dvh',display:'grid',placeItems:'center',padding:24,boxSizing:'border-box',background:'var(--background, #f4f6fb)'}}><section className="panel" style={{maxWidth:430,textAlign:'center',padding:28}}><img src="/logo.png" alt="AE" style={{width:90}}/><h1>Update AE to continue</h1><p>{rule.message}</p><p>Installed build: {build}</p><a className="button primary" href="https://play.google.com/store/apps/details?id=com.affiliateae.app" target="_blank" rel="noreferrer">Update on Google Play</a><div style={{marginTop:16,display:'flex',gap:12,justifyContent:'center',flexWrap:'wrap'}}><button className="button secondary" onClick={()=>void q.refetch()}>Check again</button><button className="button secondary" onClick={onLogout}>Sign out</button></div></section></main>;
}
