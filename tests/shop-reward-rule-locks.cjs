const assert=require('node:assert/strict'),rules=require('../backend/shop-reward-rules.cjs'),locks=require('../backend/checkout-rule-locks.cjs');
const docs=new Map();let serial=Promise.resolve(),seq=0,mirrors=0;
const snap=path=>({exists:docs.has(path),data:()=>structuredClone(docs.get(path))});
const ref=path=>({path,id:path.split('/').at(-1),get:async()=>snap(path)});
const database=async()=>({collection:name=>({doc:id=>ref(name+'/'+(id||String(++seq)))}),runTransaction(fn){const job=serial.then(async()=>{const writes=[];const out=await fn({get:async r=>snap(r.path),set:(r,v)=>writes.push([r.path,v]),update:(r,v)=>writes.push([r.path,{...docs.get(r.path),...v}])});for(const[k,v]of writes)docs.set(k,structuredClone(v));return out;});serial=job.catch(()=>{});return job;}});
const merchant='11111111-1111-4111-8111-111111111111';
const supabase={from(table){return{select(){return this},eq(){return this},update(){mirrors++;return this},maybeSingle:async()=>({data:table==='customers'?{id:'customer'}:{id:merchant,earn_points_per_100:10,redeem_discount_per_100:5,redeem_discount_type:'percentage'}}),then(resolve){return Promise.resolve({error:null}).then(resolve)}}}};
const paths={};const auth=()=>{},merchantRole=()=>{};locks.register({post(path,...handlers){paths[path]=handlers;}},{auth,merchantRole,database,supabase});
async function create(requestKey,code='C001',owner=merchant){const res={code:200,set(){},status(n){this.code=n;return this},json(v){this.body=v;return this}};await paths['/api/merchant/checkout-rule-locks'].at(-1)({auth:{profile:{merchant_id:owner}},body:{customerCode:code,requestKey}},res);return res;}
(async()=>{
 docs.set('ae_counter_settings/'+merchant,{enabled:true,pointsPer100:5,discountValue:99,minimumBillAmount:100});
 const first=await rules.load({database,supabase,merchantId:merchant});assert.equal(first.pointsPer100,10);assert.equal(first.discountValue,5);assert.equal(first.minimumBillAmount,100);assert.equal(first.enabled,true);assert.equal(docs.size,1,'Reading legacy settings does not rewrite shops');
 assert.equal(paths['/api/merchant/checkout-rule-locks'][0],auth);assert.equal(paths['/api/merchant/checkout-rule-locks'][1],merchantRole);
 const created=await create('checkout-session-00000001');assert.equal(created.code,200);const id=created.body.id;assert.equal(created.body.policy.pointsPer100,10);
 const next={pointsPer100:20,discountType:'flat',discountValue:250,minimumBillAmount:500};
 await rules.save({database,supabase,merchantId:merchant,policy:next,actor:{id:'owner',role:'merchant'}});
 assert.equal((await rules.load({database,supabase,merchantId:merchant})).pointsPer100,20);assert.equal((await locks.read({database,id,merchantId:merchant,customerCode:'C001'})).policy.pointsPer100,10,'An in-flight checkout keeps the old merchant rule');
 assert.equal((await create('checkout-session-00000001')).body.policy.pointsPer100,10,'Retrying rule loading does not replace its snapshot');
 const newer=await create('checkout-session-00000002');assert.equal(newer.body.policy.pointsPer100,20);
 assert.equal((await create('checkout-session-00000001','OTHER')).code,409);
 await assert.rejects(()=>locks.read({database,id,merchantId:'other',customerCode:'C001'}),e=>e.status===404);
 const binding={database,id,merchantId:merchant,customerCode:'C001',operationKey:'purchase-1',context:{amount:1000,rate:10}};
 await Promise.all([locks.bind(binding),locks.bind(binding)]);await assert.rejects(()=>locks.bind({...binding,operationKey:'purchase-2'}),e=>e.status===409);await assert.rejects(()=>locks.bind({...binding,context:{amount:2000,rate:10}}),e=>e.status===409);
 docs.get(locks.COLLECTION+'/'+id).expiresAt=1;assert.equal((await locks.read({database,id,merchantId:merchant,customerCode:'C001'})).policy.pointsPer100,10,'A bound uncertain retry remains recoverable with the same purchase key');
 await locks.release({database,id,operationKey:'wrong'});assert.equal(docs.get(locks.COLLECTION+'/'+id).operationKey,'purchase-1');await locks.release({database,id,operationKey:'purchase-1'});await assert.rejects(()=>locks.read({database,id,merchantId:merchant,customerCode:'C001'}),e=>e.status===409);
 const before=docs.size,oldMirrors=mirrors;await assert.rejects(()=>rules.save({database,supabase,merchantId:merchant,policy:{...next,pointsPer100:99},actor:{id:'staff',role:'counter_staff'},authorize:async()=>{throw Object.assign(Error('Permission revoked'),{status:403})}}),e=>e.status===403);assert.equal(docs.size,before);assert.equal(mirrors,oldMirrors);assert.equal((await rules.load({database,supabase,merchantId:merchant})).pointsPer100,20);
 for(const value of [true,'',null])assert.throws(()=>rules.normalize({...next,pointsPer100:value}));
 console.log('PASS: Merchant Reward Settings override divergent counter copies, global changes affect new checkouts, old quotes remain fixed, owners/shops are isolated and rule-lock retries cannot change purchase details.');
})().catch(e=>{console.error(e);process.exitCode=1;});
