const assert=require('node:assert/strict');
const {registerPucReminders,parameters,expiryMessage,indiaDay}=require('../backend/puc-reminders.cjs');
const row={name:'Customer',phone:'9876543210',model:'Swift',plate:'KL70B5363',expiryDate:'2026-12-11',status:'completed',consent:true};
const shop={id:'shop',name:'PUC Centre',address:'Chittur',merchant_categories:{name:'PUC'}};
const a='a'.repeat(64),b='b'.repeat(64),docs=new Map([[`ae_puc_shops/shop/registrations/${a}`,row],[`ae_puc_shops/shop/registrations/${b}`,row]]);
let clock=new Date('2026-12-01T10:00:00Z'),sends=0,pushes=0,fail=false,pushOK=true,approved=true,category='PUC',queue=Promise.resolve();
function ref(path){return {path,collection:n=>({doc:id=>ref(path+'/'+n+'/'+id)}),get:async()=>({exists:docs.has(path),data:()=>docs.get(path)}),update:async value=>docs.set(path,{...docs.get(path),...value})};}
const store={collection:n=>({doc:id=>ref(n+'/'+id)}),runTransaction(fn){const job=queue.then(()=>fn({get:r=>r.get(),set:(r,d)=>docs.set(r.path,d)}));queue=job.catch(()=>{});return job;}};
const db={from(table){return {select(){return this},eq(){return this},in(){return this},async maybeSingle(){return {data:table==='customers'?{id:'customer'}:{...shop,merchant_categories:{name:category}}};}};}};
const routes={};registerPucReminders({post:(path,...args)=>routes[path.includes('batch')?'batch':'single']=args.at(-1)},{db,database:async()=>store,auth:()=>{},merchantRole:()=>{},now:()=>clock,resolveTemplate:async()=>approved?{name:'template',language:'en'}:null,send:async payload=>{sends++;assert.equal(payload.components[0].parameters.length,6);assert.equal(payload.recipient,'919876543210');return {sent:!fail};},pushCustomer:async(id,title,body,data)=>{pushes++;assert.equal(id,'customer');assert.match(body,/കാലാവധി/);assert.equal(data.type,'puc_reminder');return pushOK;}});
async function call(channel='whatsapp',ids=null,id=a){const res={code:200,status(n){this.code=n;return this},json(value){this.body=value;return this}};await routes[ids?'batch':'single']({params:{id},body:{channel,...(ids?{ids}:{})},auth:{profile:{merchant_id:'shop'}}},res);return res;}
(async()=>{
 assert.equal(indiaDay('2026-12-01T18:30:00Z'),'2026-12-02');
 assert.equal(expiryMessage(row,shop,clock).days,10);assert.match(expiryMessage(row,shop,clock).body,/10 ദിവസത്തിനകം/);
 assert.match(expiryMessage(row,shop,'2026-12-07').body,/4 ദിവസത്തിനകം/);
 assert.equal(expiryMessage(row,shop,'2026-12-11').days,0);assert.match(expiryMessage(row,shop,'2026-12-12').title,/അവസാനിച്ചു/);
 assert.throws(()=>expiryMessage({...row,expiryDate:'2026-02-30'},shop,clock));assert.throws(()=>parameters({...row,consent:false},shop));
 category='Salon';assert.equal((await call()).code,403);category='PUC';approved=false;assert.equal((await call()).code,503);approved=true;
 assert.equal((await call('invalid')).code,400);assert.equal((await call('whatsapp',null,'c'.repeat(64))).code,404);
 const concurrent=await Promise.all([call(),call()]);assert.deepEqual(concurrent.map(r=>r.code).sort(),[200,409]);assert.equal(sends,1);
 clock=new Date('2026-12-01T18:29:00Z');assert.equal((await call()).code,409);
 const batch=await call('whatsapp',[a,a,b]);assert.equal(batch.body.processed,2);assert.equal(batch.body.skipped,2);assert.equal(sends,1);
 assert.equal((await call('push')).body.pushAccepted,1);assert.equal((await call('push')).code,409);assert.equal(pushes,1);
 clock=new Date('2026-12-01T18:30:00Z');assert.equal((await call()).code,200);assert.equal(sends,2);
 clock=new Date('2026-12-03T10:00:00Z');fail=true;assert.equal((await call()).code,503);assert.equal((await call()).code,409);assert.equal(sends,3);fail=false;
 pushOK=false;assert.equal((await call('push')).body.pushAccepted,0);pushOK=true;assert.equal((await call('push')).body.pushAccepted,1);
 clock=new Date('2026-12-04T10:00:00Z');docs.set(`ae_puc_shops/shop/registrations/${a}/reminders/${row.expiryDate}`,{status:'accepted',updatedAt:clock.getTime()});assert.equal((await call()).code,409);assert.equal(sends,3);
 console.log('PASS: IST day boundaries, concurrent and cross-route duplicates, legacy send protection, consent, category, Malayalam days, accurate push results. Mock sends only.');
})().catch(e=>{console.error(e);process.exitCode=1});
