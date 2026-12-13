// Configure catalog/policy and optionally provision Razorpay plan definitions.
// This script never creates customer subscriptions, mandates, or charges.
require('dotenv').config({ quiet:true });
const fs=require('node:fs');const path=require('node:path');
const {initializeApp,cert}=require('firebase-admin/app');const {getFirestore}=require('firebase-admin/firestore');
const {KEY,DEFAULT_PLANS,validatePlans}=require('../backend/subscription-catalog.cjs');
const {DEFAULT_POLICY}=require('../backend/merchant-subscriptions.cjs');
const {ensureProviderPlan}=require('../backend/puc-plan-catalog.cjs');
(async()=>{
  const file=path.join(__dirname,'../firebase-service-account.json');
  const credentials=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  initializeApp({credential:cert(credentials)});const store=getFirestore();
  const catalog=store.collection('ae_server_settings').doc(KEY),policy=store.collection('ae_server_settings').doc('merchant_subscription_policy');
  const plans=await store.runTransaction(async tx=>{
    const [current,controls]=await Promise.all([tx.get(catalog),tx.get(policy)]);
    const existing=current.exists?validatePlans(current.data().plans):validatePlans(DEFAULT_PLANS);
    const plans=existing.map(p=>{const desired=DEFAULT_PLANS.find(d=>d.id===p.id);return desired?{...p,name:desired.name,monthly:desired.monthly}:p;});
    tx.set(catalog,{plans,updatedAt:new Date().toISOString()},{merge:true});
    if(!controls.exists)tx.set(policy,DEFAULT_POLICY);
    return plans;
  });
  console.log(JSON.stringify({plans:plans.map(p=>({name:p.name,monthly:p.monthly})),enforcementEnabled:(await policy.get()).data().enforcementEnabled}));
  if(process.argv.includes('--provision')){
    if(!process.env.RAZORPAY_KEY_ID||!process.env.RAZORPAY_KEY_SECRET)throw Error('Razorpay credentials are missing.');
    const razorpay=new (require('razorpay'))({key_id:process.env.RAZORPAY_KEY_ID,key_secret:process.env.RAZORPAY_KEY_SECRET});
    for(const plan of plans){const provider=await ensureProviderPlan(async()=>store,razorpay,plan);console.log(JSON.stringify({name:plan.name,monthly:plan.monthly,providerPlanId:provider.id,mode:process.env.RAZORPAY_KEY_ID.startsWith('rzp_live_')?'live':'test'}));}
  }
})().catch(e=>{console.error(e.error?.description||e.message||'Subscription setup failed.');process.exitCode=1;});
