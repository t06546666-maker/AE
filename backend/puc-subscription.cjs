const MONTHLY_AMOUNT=35000;
const PLAN_ID=process.env.RAZORPAY_PUC_MONTHLY_PLAN_ID||'';
const eligibleCategory=name=>require('./puc-register.cjs').eligibleCategory(name);
const { readPucPlan, ensureProviderPlan, verifyCatalogSubscription } = require('./puc-plan-catalog.cjs');

function registerPucSubscription(app,{db,database,billing,auth,merchantRole,razorpay,publicKey=process.env.RAZORPAY_KEY_ID||'',now=()=>new Date()}){
 const shopFor=async req=>{
  const result=await db.from('active_merchants').select('id,name,merchant_categories(name)').eq('id',req.auth.profile.merchant_id).maybeSingle();
  if(result.error)throw Object.assign(Error('PUC shop details are unavailable.'),{status:503});
  if(!result.data||!eligibleCategory(result.data.merchant_categories?.name))throw Object.assign(Error('This payment plan is only for PUC category shops.'),{status:403});
  return result.data;
 };
 app.get('/api/merchant/puc/subscription',auth,merchantRole,async(req,res)=>{
  try{
   const shop=await shopFor(req),fields='puc_subscription_expires_at,puc_subscription_mandate_id,puc_subscription_status',result=await db.from('merchants').select(fields).eq('id',shop.id).maybeSingle();
   if(result.error)return res.status(503).json({error:'PUC payment status is unavailable.'});
   const expiresAt=result.data?.puc_subscription_expires_at||null,active=Boolean(expiresAt&&Date.parse(expiresAt)>now().getTime());
   const catalog=await readPucPlan(database,shop.merchant_categories?.name);
   if(billing){const state=await billing.status(shop.id);return res.json({eligible:true,shopName:shop.name,planId:catalog.id,planName:catalog.name,benefits:catalog.benefits,amount:catalog.monthly,currency:'INR',period:'monthly',active:state.status==='active'||state.status==='grace',expiresAt:state.paidUntil?new Date(state.paidUntil).toISOString():null,autopayAvailable:state.autopayAvailable,status:state.providerStatus});}
   const autopayAvailable=Boolean(razorpay&&publicKey&&process.env.RAZORPAY_KEY_SECRET&&process.env.RAZORPAY_PUC_WEBHOOK_SECRET);
   return res.json({eligible:true,shopName:shop.name,planId:catalog.id,planName:catalog.name,benefits:catalog.benefits,amount:catalog.monthly,currency:'INR',period:'monthly',active,expiresAt,mandateId:result.data?.puc_subscription_mandate_id||null,autopayAvailable,status:result.data?.puc_subscription_status||null,message:autopayAvailable?'':'PUC AutoPay will be enabled after payment setup is connected.'});
  }catch(e){return res.status(e.status||503).json({error:e.status?e.message:'PUC payment status is unavailable.'});}
 });
 app.post('/api/merchant/puc/subscription',auth,merchantRole,async(req,res)=>{
  try{
   const shop=await shopFor(req);
   if(!razorpay||!publicKey||!process.env.RAZORPAY_KEY_SECRET||!process.env.RAZORPAY_PUC_WEBHOOK_SECRET)return res.status(503).json({error:'AutoPay will be enabled after payment setup is connected. No payment was started.'});
   const catalog=await readPucPlan(database,shop.merchant_categories?.name);
   if(billing)return res.json(await billing.start(shop.id,req.auth.user.id,{planId:'automation',expectedAmount:req.body?.expectedAmount??catalog.monthly,expectedName:req.body?.expectedName??catalog.name}));
   if(req.body?.expectedAmount!==undefined && (Number(req.body.expectedAmount)!==catalog.monthly || req.body.expectedName!==catalog.name))return res.status(409).json({error:'This plan has changed. Refresh and review the latest price before continuing.'});
   const prior=await db.from('merchants').select('puc_subscription_expires_at').eq('id',shop.id).maybeSingle();
   if(prior.error)return res.status(503).json({error:'Could not check the current PUC plan.'});
   if(prior.data?.puc_subscription_expires_at&&Date.parse(prior.data.puc_subscription_expires_at)>now().getTime())return res.status(409).json({error:'This PUC plan is already active.'});
   const provider=await ensureProviderPlan(database,razorpay,catalog),amount=Math.round(catalog.monthly*100);
   const subscription=await razorpay.subscriptions.create({plan_id:provider.id,total_count:120,customer_notify:1,notes:{merchant_id:shop.id,merchant_user_id:req.auth.user.id,category:'PUC',monthly_amount_paise:String(amount),ae_catalog_version:provider.version,ae_catalog_plan:catalog.id}});
   if(!subscription?.id||subscription.plan_id!==provider.id||Number(subscription.notes?.monthly_amount_paise)!==amount)return res.status(502).json({error:'The payment provider returned unexpected plan details. No checkout was opened.'});
   const saved=await db.from('merchants').update({puc_subscription_id:subscription.id,puc_subscription_status:subscription.status||'created'}).eq('id',shop.id).select('id').maybeSingle();
   if(saved.error||!saved.data){try{await razorpay.subscriptions.cancel(subscription.id,false);}catch{}return res.status(503).json({error:'Could not save the PUC plan before opening payment. No checkout was opened.'});}
   return res.json({success:true,key:publicKey,subscription:{id:subscription.id,planId:provider.id,planName:catalog.name,amount:catalog.monthly,currency:'INR',name:shop.name,expiresAt:subscription.current_end||null}});
  }catch(e){return res.status(e.status||503).json({error:e.status?e.message:'Could not start PUC AutoPay. No payment was confirmed.'});}
 });
 app.post('/api/webhooks/razorpay/puc',async(req,res)=>{
  const secret=process.env.RAZORPAY_PUC_WEBHOOK_SECRET,signature=req.headers['x-razorpay-signature'];
  if(!secret||!razorpay||!req.rawBody||typeof signature!=='string')return res.sendStatus(503);
  const expected=require('node:crypto').createHmac('sha256',secret).update(req.rawBody).digest('hex');
  if(signature.length!==expected.length||!require('node:crypto').timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))return res.sendStatus(401);
  try{
   const event=req.body?.event,payload=req.body?.payload||{},sub=payload.subscription?.entity,payment=payload.payment?.entity;
   const sid=String(sub?.id||payment?.subscription_id||''),merchantId=String(sub?.notes?.merchant_id||'');
   const acceptedEvents=new Set(['subscription.activated','subscription.charged','subscription.resumed','subscription.cancelled','subscription.halted','subscription.completed']);
   if(!acceptedEvents.has(event)||!/^sub_[A-Za-z0-9]+$/.test(sid)||!/^[-\da-f]{36}$/i.test(merchantId))return res.sendStatus(400);
   const details=await razorpay.subscriptions.fetch(sid);
   const legacy=Boolean(PLAN_ID&&details.plan_id===PLAN_ID&&Number(details.notes?.monthly_amount_paise)===MONTHLY_AMOUNT);
   if(String(details.notes?.merchant_id)!==merchantId||(!legacy&&!await verifyCatalogSubscription(database,details)))return res.sendStatus(400);
   const eventId=req.headers['x-razorpay-event-id'];if(typeof eventId!=='string'||!eventId.trim()||eventId.length>255)return res.sendStatus(400);
   const record={event_id:eventId,subscription_id:sid,merchant_id:merchantId,event_type:event,payment_id:payment?.id||null};
   const inserted=await db.from('puc_subscription_events').insert(record).select('event_id').maybeSingle();
   if(inserted.error){const existing=await db.from('puc_subscription_events').select('event_id').eq('event_id',eventId).maybeSingle();if(existing.data)return res.sendStatus(200);return res.sendStatus(503);}
   const activeEvents=new Set(['subscription.activated','subscription.charged','subscription.resumed']);
   const inactiveEvents=new Set(['subscription.cancelled','subscription.halted','subscription.completed']);
   const paidAt=payment?.created_at?new Date(Number(payment.created_at)*1000).toISOString():new Date().toISOString();
   const updates={puc_subscription_status:details.status||event.replace('subscription.','')};
   if(activeEvents.has(event))updates.puc_subscription_expires_at=new Date((details.current_end||Math.floor(Date.now()/1000)+30*86400)*1000).toISOString();
   // Cancellation and halted renewals must not remove time already paid for.
   if(payment?.id)updates.puc_subscription_last_payment_at=paidAt;
   const changed=await db.from('merchants').update(updates).eq('id',merchantId).eq('puc_subscription_id',sid).select('id').maybeSingle();
   if(changed.error||!changed.data){await db.from('puc_subscription_events').delete().eq('event_id',eventId);return res.sendStatus(503);}
   return res.sendStatus(200);
  }catch{return res.sendStatus(503);}
 });
}
module.exports={registerPucSubscription,MONTHLY_AMOUNT};
