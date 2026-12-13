const assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../server.js'),'utf8');
const authSource=source.slice(source.indexOf('async function requireAuth('),source.indexOf('const CUSTOMER_JWT_SECRET'));
const {exemptPath}=require('../backend/merchant-subscriptions.cjs');
let role='merchant',checked=0;
const profile=()=>({id:'user',role,merchant_id:'shop',must_change_password:false});
const db={from:table=>({select(){return this;},eq(){return this;},single:async()=>({data:profile()}),maybeSingle:async()=>({data:{id:'shop'}})})};
const billing={async authorize(id,path){checked++;assert.equal(id,'shop');if(!exemptPath(path))throw Object.assign(Error('Subscription expired'),{status:402,code:'SUBSCRIPTION_REQUIRED'});}};
const handler=new Function('requireSupabase','supabaseAuth','supabaseAdmin','merchantBilling',authSource+';return requireAuth;')(()=>true,{auth:{getUser:async()=>({data:{user:{id:'user'}}})}},db,billing);
async function invoke(path){let next=false;const res={code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};await handler({headers:{authorization:'Bearer test'},path},res,()=>{next=true;});return{...res,next};}
(async()=>{
  for(const path of ['/api/checkouts','/api/customers','/api/dashboard','/api/merchant/salon/config','/api/merchant/puc/records']){const r=await invoke(path);assert.equal(r.code,402);assert.equal(r.next,false);assert.equal(r.body.code,'SUBSCRIPTION_REQUIRED');}
  for(const path of ['/api/auth/me','/api/merchant/subscription','/api/merchant/subscription/cancel','/api/subscription-catalog'])assert.equal((await invoke(path)).next,true);
  role='admin';const before=checked;assert.equal((await invoke('/api/dashboard')).next,true);assert.equal(checked,before,'admin is not subscription gated');
  console.log('PASS: authenticated expired merchants blocked on CRM, checkout, reports, salon and PUC APIs; renewal/login remain accessible; admin unaffected');
})().catch(e=>{console.error(e);process.exitCode=1;});
