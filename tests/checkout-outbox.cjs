const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const text=fs.readFileSync('src/checkoutOutboxCore.ts','utf8');
const compiled=ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const loaded={exports:{}};new Function('exports','module',compiled)(loaded.exports,loaded);
const {createCheckoutOutbox}=loaded.exports;
const input={id:'a'.repeat(20),channel:'account',kind:'decision',value:'confirm'};
function fixture(send){const values=new Map();let actor='owner',time=10000;const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};const deps={storage,identity:()=>actor,send,changed(){},now:()=>time};return{values,deps,queue:createCheckoutOutbox(deps),actor:v=>actor=v,advance:ms=>time+=ms};}
(async()=>{
 let release,calls=0;
 const first=fixture(()=>{calls++;return new Promise(resolve=>release=resolve)});
 const job=first.queue.enqueue(input);assert.equal(job.id,input.id);assert.equal(calls,0,'Saving returns before networking');
 const waiting=first.queue.flush();assert.equal(calls,1);first.queue.enqueue(input);await first.queue.flush();assert.equal(calls,1,'Repeated OK/flush never starts a second in-flight request');assert.equal(first.queue.queued(input.id,'account'),true);
 assert.throws(()=>first.queue.enqueue({...input,value:'cancel'}),/already has a saved action/);
 release();await waiting;assert.equal(first.queue.queued(input.id,'account'),false);
 let reloadCalls=0;const restart=fixture(async()=>{reloadCalls++});restart.queue.enqueue(input);
 const recovered=createCheckoutOutbox(restart.deps);await recovered.flush();assert.equal(reloadCalls,1,'A persisted action survives component/app destruction and is resumed');
 let isolationCalls=0;const isolated=fixture(async()=>{isolationCalls++});isolated.queue.enqueue(input);isolated.actor('different-owner');await isolated.queue.flush();assert.equal(isolationCalls,0);assert.equal(isolated.queue.queued(input.id,'account'),false);isolated.actor('owner');await isolated.queue.flush();assert.equal(isolationCalls,1);
 let attempts=0;const retry=fixture(async()=>{if(++attempts===1)throw Error('Network offline')});retry.queue.enqueue({...input,kind:'select',value:'cash'});await retry.queue.flush();assert.equal(retry.queue.queued(input.id,'account'),true);await retry.queue.flush();assert.equal(attempts,1);retry.advance(3000);await retry.queue.flush();assert.equal(attempts,2);assert.equal(retry.queue.queued(input.id,'account'),false);
 const failed=fixture(async()=>{throw Object.assign(Error('Permission revoked'),{status:403})});failed.queue.enqueue(input);await failed.queue.flush();assert.equal(failed.queue.failures().length,1);assert.equal(failed.queue.queued(input.id,'account'),false);failed.queue.acknowledge(failed.queue.failures()[0]);assert.equal(failed.queue.failures().length,0);assert.ok([...failed.values.values()][0].includes('Permission revoked'),'Failed actions are retained, not claimed successful or discarded');
 const full=fixture(async()=>{throw Error('Must not send')});full.deps.storage.setItem=()=>{throw Error('Storage full')};assert.throws(()=>full.queue.enqueue(input),/Storage full/);
 const corrupt=fixture(async()=>{});corrupt.values.set('ae.checkout-outbox.v1','broken');assert.throws(()=>corrupt.queue.enqueue(input),/JSON/);assert.equal(corrupt.values.get('ae.checkout-outbox.v1'),'broken');assert.equal(corrupt.queue.queued(input.id,'account'),false);
 console.log('PASS: instant durable enqueue, app-restart recovery, duplicate suppression, immutable action, account isolation, offline backoff, visible retained failures and storage-failure safety.');
})().catch(e=>{console.error(e);process.exitCode=1});
