export type CheckoutJob = { id:string; actor:string; channel:'account'|'counter'; kind:'select'|'decision'; value:'cash'|'upi'|'confirm'|'cancel'; createdAt:number; attempts:number; nextAt:number; failed?:string; notified?:boolean };
type Dependencies={storage:Pick<Storage,'getItem'|'setItem'>;identity:(channel:CheckoutJob['channel'])=>string;send:(job:CheckoutJob)=>Promise<void>;changed:(job:CheckoutJob,event:'saved'|'completed'|'failed')=>void;now?:()=>number};
const KEY='ae.checkout-outbox.v1';
export function createCheckoutOutbox(deps:Dependencies){
 const now=deps.now||Date.now,inflight=new Set<string>();
 const key=(j:CheckoutJob)=>[j.channel,j.actor,j.id].join(':');
 function read():CheckoutJob[]{const raw=deps.storage.getItem(KEY);if(!raw)return[];const rows=JSON.parse(raw);if(!Array.isArray(rows)||rows.some(j=>!j||!/^[a-zA-Z0-9]{20}$/.test(j.id)||typeof j.actor!=='string'||!j.actor||!['account','counter'].includes(j.channel)||!['select','decision'].includes(j.kind)||!(j.kind==='select'?['cash','upi']:['confirm','cancel']).includes(j.value)||!Number.isFinite(j.createdAt)||!Number.isFinite(j.nextAt)))throw Error('Saved checkout requests need review. Please contact AE support.');return rows;}
 function write(rows:CheckoutJob[]){deps.storage.setItem(KEY,JSON.stringify(rows));}
 function update(job:CheckoutJob,change:(current:CheckoutJob)=>CheckoutJob|null){write(read().flatMap(row=>key(row)!==key(job)?[row]:(()=>{const next=change(row);return next?[next]:[];})()));}
 function enqueue(input:Pick<CheckoutJob,'id'|'channel'|'kind'|'value'>){
  const actor=deps.identity(input.channel);if(!actor)throw Error('Please sign in again before sending checkout.');
  if(!/^[a-zA-Z0-9]{20}$/.test(input.id))throw Error('Invalid checkout request.');
  const job:CheckoutJob={...input,actor,createdAt:now(),attempts:0,nextAt:now()},rows=read(),existing=rows.find(r=>key(r)===key(job));
  if(existing){if(existing.kind!==job.kind||existing.value!==job.value)throw Error('This checkout already has a saved action. Please check its status.');if(existing.failed){update(existing,current=>({...current,failed:undefined,notified:false,nextAt:now()}));}return existing;}
  if(rows.length>=200)throw Error('Please reconnect to finish your saved checkouts before adding another.');
  write([...rows,job]);deps.changed(job,'saved');return job;
 }
 async function flush(){
  const jobs=read().filter(j=>!j.failed&&j.nextAt<=now()&&deps.identity(j.channel)===j.actor&&!inflight.has(key(j)));
  await Promise.all(jobs.map(async job=>{
   inflight.add(key(job));
   try{
    if(now()-job.createdAt>86400000)throw Object.assign(Error('This saved checkout expired. Please check with the shop.'),{status:410});
    await deps.send(job);update(job,()=>null);deps.changed(job,'completed');
   }catch(error){
    const e=error as Error&{status?:number};const status=Number(e.status)||0;
    const retry=!status||status>=500||[401,408,429].includes(status)||status===409&&/processing|being confirmed|retry|being reviewed/i.test(e.message);
    if(retry)update(job,current=>({...current,attempts:current.attempts+1,nextAt:now()+Math.min(120000,2000*2**Math.min(current.attempts,6))}));
    else{update(job,current=>({...current,failed:e.message||'Checkout needs review.'}));deps.changed({...job,failed:e.message},'failed');}
   }finally{inflight.delete(key(job));}
  }));
 }
 function queued(id:string,channel:CheckoutJob['channel']){try{return read().some(j=>j.id===id&&j.channel===channel&&j.actor===deps.identity(channel)&&!j.failed);}catch{return false;}}
 function failures(){return read().filter(j=>j.failed&&!j.notified&&deps.identity(j.channel)===j.actor);}
 function acknowledge(job:CheckoutJob){update(job,current=>({...current,notified:true}));}
 return{enqueue,flush,queued,failures,acknowledge};
}
