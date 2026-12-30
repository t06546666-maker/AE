const crypto=require('node:crypto');
const {normalizedCode,couponRef,inspect}=require('./checkout-coupon.cjs');
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
function amount(value){const n=Number(value);if(!Number.isFinite(n)||n<1||n>100000||Math.abs(n*100-Math.round(n*100))>.00001)fail('Enter a valid amount from ₹1 to ₹1,00,000.');return n;}
function registerManualCoupons(app,{auth,adminRole,merchantRole,customerAuth,database,supabase,pushCustomer,notifyCheckout,subscriptionAccess,checkout,points}){
 const wrap=fn=>async(req,res)=>{res.set('Cache-Control','no-store');try{await fn(req,res);}catch(e){res.status(e.status||503).json({error:e.status?e.message:'Manual coupons are temporarily unavailable. Please retry.'});}};
 async function shop(id){if(!/^[a-f0-9-]{36}$/i.test(id||''))fail('Select a shop.');const r=await supabase.from('active_merchants').select('id,name,earn_points_per_100').eq('id',id).maybeSingle();if(r.error||!r.data)fail('This shop is not available.',409);return r.data;}
 async function owned(req,code){code=normalizedCode(code);const db=await database(),index=await db.collection('ae_coupon_codes').doc(code).get();if(!index.exists||index.data().customerId!==req.customer.id||!index.data().manualCouponId)fail('Coupon not found.',404);const ref=couponRef(db,index.data()),doc=await ref.get();if(!doc.exists)fail('Coupon not found.',404);return{code,db,ref,coupon:doc.data()};}
 app.post('/api/admin/manual-coupons',auth,adminRole,wrap(async(req,res)=>{
  const digits=String(req.body.phone||'').replace(/\D/g,''),phone=digits.length===12&&digits.startsWith('91')?digits.slice(2):digits;if(!/^[6-9]\d{9}$/.test(phone))fail('Enter the registered customer mobile number.');
  const value=amount(req.body.amount),merchant=await shop(req.body.merchantId),days=Number(req.body.validDays??7);if(!Number.isInteger(days)||days<1||days>365)fail('Validity must be 1–365 days.');
  const found=await supabase.from('customers').select('id,name,customer_code').in('phone',[phone,'91'+phone,'+91'+phone]).limit(2);if(found.error)fail('Could not look up the customer.',503);if(found.data?.length!==1)fail(found.data?.length?'Multiple customer accounts match this number. Resolve duplicates first.':'No registered customer matches this number.',409);
  const customer=found.data[0],key=req.get('Idempotency-Key');if(!/^[a-zA-Z0-9-]{16,80}$/.test(key||''))fail('Refresh the form before sending.');
  const fingerprint=crypto.createHash('sha256').update(JSON.stringify([customer.id,merchant.id,value,days])).digest('hex'),db=await database(),audit=db.collection('ae_manual_coupon_issues').doc(crypto.createHash('sha256').update(req.auth.profile.id+':'+key).digest('hex'));
  const result=await db.runTransaction(async tx=>{
   const prior=await tx.get(audit);if(prior.exists){if(prior.data().fingerprint!==fingerprint)fail('This submission changed. Refresh the form.',409);return{...prior.data(),replay:true};}
   const code=crypto.randomBytes(16).toString('hex'),now=Date.now(),coupon={code,customerId:customer.id,customerName:customer.name,merchantId:merchant.id,merchantName:merchant.name,value,status:'available',revealed:false,manual:true,issuedAt:new Date(now).toISOString(),expiresAt:new Date(now+days*86400000).toISOString(),issuedBy:req.auth.profile.id};
   tx.create(db.collection('ae_coupon_codes').doc(code),{customerId:customer.id,manualCouponId:code});tx.create(db.collection('ae_customer_manual_coupons').doc(customer.id).collection('coupons').doc(code),coupon);tx.set(audit,{fingerprint,...coupon});return coupon;
  });
  let notificationAccepted=false;if(!result.replay){try{notificationAccepted=Boolean(await pushCustomer(customer.id,'You have a new gift from AE','Scratch to reveal your coupon. Show the revealed coupon to shop staff at checkout.',{type:'manual_coupon',url:'/customer/shop-scan?coupon='+result.code,code:result.code,merchantId:merchant.id}));}catch{}}
  res.json({success:true,coupon:result,notificationAccepted,replay:!!result.replay});
 }));
 app.get('/api/customer/manual-coupons',customerAuth,wrap(async(req,res)=>{const db=await database(),docs=await db.collection('ae_customer_manual_coupons').doc(req.customer.id).collection('coupons').orderBy('issuedAt','desc').limit(50).get();res.json({coupons:docs.docs.map(d=>({...d.data(),checkoutUrl:'/customer/shop-scan?coupon='+d.id}))});}));
 app.get('/api/customer/manual-coupons/:code',customerAuth,wrap(async(req,res)=>{const {coupon}=await owned(req,req.params.code);res.json({coupon});}));
 app.post('/api/customer/manual-coupons/:code/reveal',customerAuth,wrap(async(req,res)=>{
  const {db,ref}=await owned(req,req.params.code);
  const coupon=await db.runTransaction(async tx=>{const doc=await tx.get(ref),row=doc.data();if(!doc.exists||row.customerId!==req.customer.id)fail('Coupon not found.',404);if(row.status!=='available'||!Number.isFinite(Date.parse(row.expiresAt))||Date.parse(row.expiresAt)<=Date.now())fail('This coupon is no longer available.',409);if(!row.revealed)tx.update(ref,{revealed:true,revealedAt:new Date().toISOString()});return{...row,revealed:true};});
  res.json({coupon});
 }));
 app.post('/api/customer/manual-coupons/:code/checkout',customerAuth,wrap(async(req,res)=>{
  const {code,coupon,db}=await owned(req,req.params.code),bill=amount(req.body.amount),merchant=await shop(coupon.merchantId);await subscriptionAccess(merchant.id,'/api/checkouts');await subscriptionAccess(merchant.id,'/api/merchant/shop-coupons');
  await inspect({database,code,merchantId:merchant.id,customerId:req.customer.id,bill,discount:0});
  const settings=await db.collection('ae_counter_settings').doc(merchant.id).get(),counterFlow=settings.data()?.enabled===true,shopRules=await require('./shop-reward-rules.cjs').load({database,supabase,merchantId:merchant.id,settings:settings.data()}),rate=shopRules.pointsPer100;
  if(!Number.isInteger(rate)||rate<1||rate>100)fail('The shop reward settings need review.',409);
  const campaign=await require('./campaign-discounts.cjs').current(database,merchant.id),extra=require('./campaign-discounts.cjs').applyDiscount(bill,0,campaign.enabled?campaign.amount:0,campaign.minimumPurchase??0),couponDiscount=Math.min(coupon.value,extra.payableBeforeCoupon);const quote={amount:bill,campaignRevision:campaign.revision,...(campaign.enabled?{campaignDiscount:extra.campaignDiscount,regularDiscount:0,campaignRevision:campaign.revision}:{}),discountAmount:couponDiscount+extra.campaignDiscount,couponDiscount,payable:Math.round((extra.payableBeforeCoupon-couponDiscount)*100)/100,pointsToRedeem:0,pointsToEarn:points(bill,rate),pointsPer100:rate,discountType:'none',discountValue:0};
  const lock=db.collection('ae_shop_request_locks').doc(crypto.createHash('sha256').update(req.customer.id+':'+merchant.id).digest('hex')),ref=db.collection('ae_shop_requests').doc();
  const request=await db.runTransaction(async tx=>{
   const old=await tx.get(lock);let priorRef,prior;
   if(old.exists){priorRef=db.collection('ae_shop_requests').doc(old.data().requestId);const s=await tx.get(priorRef);prior=s.exists?s.data():null;}
   if(prior&&['processing','needs_review'].includes(prior.status))fail('A checkout needs shop review before retrying.',409);
   if(prior?.status==='pending'&&prior.expiresAt>Date.now()){if(prior.couponCode!==code||prior.amount!==bill)fail('Finish or cancel the current checkout before changing it.',409);return{id:priorRef.id,...prior};}
   const row={merchantId:merchant.id,merchantName:merchant.name,customerId:req.customer.id,customerName:req.customer.name,customerCode:req.customer.customer_code||req.customer.id,action:'earn',amount:bill,quote,couponCode:code,couponValue:coupon.value,manualCoupon:true,counterFlow,status:'pending',revision:1,createdAt:Date.now(),expiresAt:Date.now()+600000};
   if(prior?.status==='correction_requested'&&prior.couponCode===code){tx.update(priorRef,{...row,revision:prior.revision+1});return{id:priorRef.id,...row,revision:prior.revision+1};}
   tx.set(ref,row);tx.set(lock,{requestId:ref.id});return{id:ref.id,...row};
  });
  try{await notifyCheckout(merchant.id,request.id);}catch{}
  res.json({request});
 }));
 app.get('/api/merchant/manual-coupon-requests/:id',auth,merchantRole,wrap(async(req,res)=>{const db=await database();if(!/^[a-zA-Z0-9]{20}$/.test(req.params.id))fail('Invalid request.');const doc=await db.collection('ae_shop_requests').doc(req.params.id).get(),row=doc.data();if(!doc.exists||!row.manualCoupon||row.merchantId!==req.auth.profile.merchant_id)fail('Request not found.',404);res.json({request:{id:doc.id,...row}});}));
 app.post('/api/merchant/manual-coupon-requests/:id/confirm',auth,merchantRole,wrap(async(req,res)=>{
  if(!/^[a-zA-Z0-9]{20}$/.test(req.params.id))fail('Invalid request.');const db=await database(),ref=db.collection('ae_shop_requests').doc(req.params.id);
  const row=await db.runTransaction(async tx=>{const doc=await tx.get(ref),r=doc.data();if(!r?.manualCoupon||r.merchantId!==req.auth.profile.merchant_id)fail('Request not found.',404);if(r.status==='completed')return{...r,replay:true};if(!['pending','processing','needs_review'].includes(r.status)||(r.status==='pending'&&r.expiresAt<=Date.now()))fail('Request is no longer pending.',409);tx.update(ref,{status:'processing'});return r;});
  if(row.replay)return res.json({success:true,replay:true});
  const result=await checkout({...row,requestId:ref.id,staffName:'Merchant'});const ok=result.status<400&&result.body?.success===true;
  await ref.update({status:ok?'completed':'needs_review',finishedAt:Date.now(),orderId:result.body?.purchase?.order_id||result.body?.purchase?.id||null});if(!ok)fail(result.body?.error||'Checkout needs review. Retry this same checkout.',409);res.json({success:true,discount:result.body.discountAmount});
 }));
 app.post('/api/merchant/manual-coupon-requests/:id/return',auth,merchantRole,wrap(async(req,res)=>{
  const reason=String(req.body.reason||'').trim();if(!/^[a-zA-Z0-9]{20}$/.test(req.params.id)||!reason||reason.length>500)fail('Enter a reason for the correction.');
  const db=await database(),ref=db.collection('ae_shop_requests').doc(req.params.id);
  const row=await db.runTransaction(async tx=>{const doc=await tx.get(ref),row=doc.data();if(!row?.manualCoupon||row.merchantId!==req.auth.profile.merchant_id||row.status!=='pending'||row.expiresAt<=Date.now())fail('Request is no longer pending.',409);tx.update(ref,{status:'correction_requested',reason,revision:row.revision+1});return row;});
  try{await pushCustomer(row.customerId,'Coupon checkout needs correction',reason,{type:'manual_coupon',url:'/customer/shop-scan?coupon='+row.couponCode+'&request='+ref.id});}catch{}
  res.json({success:true});
 }));
}
module.exports={registerManualCoupons,amount};
