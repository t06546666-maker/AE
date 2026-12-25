const crypto=require('node:crypto');
function configurationReady(settings) {
 const triggers=settings?.triggerShops||[],shops=settings?.shops||[];
 return triggers.length>0&&triggers.every(trigger=>shops.some(shop=>shop.merchantId!==trigger.merchantId&&shop.limit>0));
}
function rewardRule(settings) {
 const rule=settings?.reward||{mode:'fixed',amount:100,min:0,max:200};
 if(!['fixed','random'].includes(rule.mode))throw Object.assign(Error('Choose fixed or random coupon value.'),{status:400});
 const integer=v=>['string','number'].includes(typeof v)&&v!==null&&v!==undefined&&typeof v!=='boolean'&&String(v).trim()!==''&&Number.isInteger(Number(v))&&Number(v)>=0&&Number(v)<=100000;
 if(rule.mode==='fixed'&&!integer(rule.amount))throw Object.assign(Error('Enter a whole coupon amount from ₹0 to ₹1,00,000.'),{status:400});
 if(rule.mode==='random'&&(!integer(rule.min)||!integer(rule.max)||Number(rule.max)<Number(rule.min)))throw Object.assign(Error('Enter a valid whole-rupee coupon range.'),{status:400});
 return {mode:rule.mode,amount:Number(rule.amount??100),min:Number(rule.min??0),max:Number(rule.max??200)};
}
function pickReward(rule, randomInt=crypto.randomInt) {return rule.mode==='fixed'?rule.amount:randomInt(rule.min,rule.max+1);}
function qualifyingPurchaseNumber(settings) {
 const value=settings?.qualifyingPurchaseNumber===undefined?1:settings.qualifyingPurchaseNumber;
 if(!['string','number'].includes(typeof value)||String(value).trim()===''||!Number.isSafeInteger(Number(value))||Number(value)<1||Number(value)>10000)throw Object.assign(Error('Choose a completed purchase number from 1 to 10,000.'),{status:400});
 return Number(value);
}
async function issueCoupon({database,customerId,orderId,purchaseMerchantId,push}){
 if(!customerId||!orderId||!purchaseMerchantId)return null;
 const db=await database(),ref=db.collection('ae_shop_coupons').doc(customerId),configRef=db.collection('ae_coupon_settings').doc('campaign');
 const result=await db.runTransaction(async tx=>{
  const existing=await tx.get(ref),config=await tx.get(configRef);if(existing.exists)return null;
  const current=config.data(),trigger=(current?.triggerShops||[]).find(s=>s.merchantId===purchaseMerchantId);
  if(!current?.active||!trigger)return null;
  const target=qualifyingPurchaseNumber(current),progressRef=db.collection('ae_coupon_purchase_progress').doc(customerId);
  const eventRef=db.collection('ae_coupon_purchase_events').doc(crypto.createHash('sha256').update(JSON.stringify([customerId,orderId])).digest('hex'));
  const [progress,event]=await Promise.all([tx.get(progressRef),tx.get(eventRef)]);
  if(event.exists)return null; // A replay or an edit never advances the purchase count.
  const previous=progress.data()?.completedPurchases??0;
  if(!Number.isSafeInteger(previous)||previous<0)throw Error('Coupon purchase count needs review.');
  const count=previous+1,completedAt=new Date().toISOString();
  const available=(current.shops||[]).filter(s=>s.merchantId!==purchaseMerchantId&&(s.issued||0)<s.limit);
  const eligible=count>=target&&(trigger.issued||0)<trigger.limit&&available.length>0;
  tx.set(progressRef,{completedPurchases:count,lastOrderId:orderId,updatedAt:completedAt});
  tx.create(eventRef,{customerId,orderId,purchaseMerchantId,purchaseNumber:count,requiredPurchaseNumber:target,rewardIssued:eligible,completedAt});
  if(!eligible)return null;
  const shop=available[crypto.randomInt(available.length)],code=crypto.randomBytes(16).toString('hex'),now=Date.now();
  const value=pickReward(rewardRule(current));
  const coupon={value,merchantId:shop.merchantId,merchantName:shop.name,code,status:'available',revealed:false,qualifyingOrderId:orderId,qualifyingMerchantId:purchaseMerchantId,qualifyingPurchaseNumber:count,requiredPurchaseNumber:target,issuedAt:new Date(now).toISOString(),expiresAt:new Date(now+7*86400000).toISOString()};
  tx.create(db.collection('ae_coupon_codes').doc(code),{customerId});tx.create(ref,coupon);
  tx.update(configRef,{shops:current.shops.map(s=>s.merchantId===shop.merchantId?{...s,issued:(s.issued||0)+1}:s),triggerShops:current.triggerShops.map(s=>s.merchantId===purchaseMerchantId?{...s,issued:(s.issued||0)+1}:s)});
  return coupon;
 });
 if(result&&push)await push(customerId,`Your ₹${result.value} coupon is ready`,'Open My Coupons and scratch to reveal your selected shop.',{url:'/customer/coupons',type:'shop_coupon'});return result;
}
function registerShopCoupons(app,{auth,customerAuth,adminRole,merchantRole,database,supabase}){
 const wrap=fn=>async(req,res)=>{res.set('Cache-Control','no-store');try{await fn(req,res);}catch(e){res.status(e.status||503).json({error:e.publicMessage||(e.status?e.message:null)||'Coupons are unavailable. Please try again.'});}};
 const fail=message=>{const e=Error(message);e.status=400;e.publicMessage=message;throw e;};
 // Visibility is separate from issuance and preserves existing coupons and allocations.
 app.get('/api/coupon-visibility',wrap(async(req,res)=>{
  const db=await database(),doc=await db.collection('ae_coupon_settings').doc('visibility').get();
  res.json({visible:doc.data()?.visible===true});
 }));
 app.get('/api/admin/coupon-visibility',auth,adminRole,wrap(async(req,res)=>{
  const db=await database(),doc=await db.collection('ae_coupon_settings').doc('visibility').get();
  res.json({visible:doc.data()?.visible===true});
 }));
 app.put('/api/admin/coupon-visibility',auth,adminRole,wrap(async(req,res)=>{
  if(typeof req.body.visible!=='boolean')fail('Choose whether coupons are visible.');
  const db=await database();await db.collection('ae_coupon_settings').doc('visibility').set({visible:req.body.visible,updatedAt:new Date().toISOString()});
  res.json({visible:req.body.visible});
 }));
 app.get('/api/admin/shop-coupons',auth,adminRole,wrap(async(req,res)=>{
  const db=await database(),doc=await db.collection('ae_coupon_settings').doc('campaign').get();
  const shops=await supabase.from('active_merchants').select('id,name').order('name');if(shops.error)throw shops.error;
  const stored=doc.data()||{active:false,shops:[]},settings={...stored,triggerShops:stored.triggerShops||[],qualifyingPurchaseNumber:qualifyingPurchaseNumber(stored)};
  const ready=configurationReady(settings);
  res.json({settings:{...settings,configurationReady:ready,issuanceEnabled:settings.active===true&&ready,...(!ready?{configurationMessage:'Select purchase-trigger shops and at least one different redemption shop for every trigger shop.'}:{})},merchants:shops.data||[]});
 }));
 app.put('/api/admin/shop-coupons',auth,adminRole,wrap(async(req,res)=>{
  function validateRows(rows,label){
   if(!Array.isArray(rows)||rows.length>100)fail('Select up to 100 '+label+'.');
   const seen=new Set();for(const row of rows){if(!row||!/^[a-f0-9-]{36}$/i.test(row.merchantId)||seen.has(row.merchantId)||!Number.isInteger(row.limit)||row.limit<1||row.limit>10000)fail('Enter valid '+label+' and whole coupon quantities.');seen.add(row.merchantId);}
  }
  validateRows(req.body.shops,'redemption shops');
  if(req.body.triggerShops!==undefined)validateRows(req.body.triggerShops,'purchase-trigger shops');
  const db=await database(),ref=db.collection('ae_coupon_settings').doc('campaign');
  // Existing admin clients may edit redemption allocation without erasing trigger rules.
  const before=(await ref.get()).data()||{},triggers=req.body.triggerShops===undefined?(before.triggerShops||[]):req.body.triggerShops;
  const ids=[...new Set([...req.body.shops,...triggers].map(s=>s.merchantId))];
  const check=ids.length?await supabase.from('active_merchants').select('id,name').in('id',ids):{data:[]};
  if(check.error||check.data.length!==ids.length)fail('A selected shop is unavailable.');
  await db.runTransaction(async tx=>{
   const old=(await tx.get(ref)).data()||{};
   function allocation(rows,previous,label){
    const result=rows.map(row=>{const prior=previous.find(s=>s.merchantId===row.merchantId);if(row.limit<(prior?.issued||0))fail(label+' quantity cannot be less than coupons already issued.');return {merchantId:row.merchantId,name:check.data.find(m=>m.id===row.merchantId)?.name||prior?.name,limit:row.limit,issued:prior?.issued||0};});
    if(previous.some(s=>s.issued>0&&!rows.some(row=>row.merchantId===s.merchantId)))fail('Keep '+label+' with issued coupons in the campaign.');return result;
   }
   const shops=allocation(req.body.shops,old.shops||[],'redemption shops');
   const triggerShops=req.body.triggerShops===undefined?(old.triggerShops||[]):allocation(req.body.triggerShops,old.triggerShops||[],'purchase-trigger shops');
   if(req.body.triggerShops===undefined&&JSON.stringify(old.triggerShops||[])!==JSON.stringify(before.triggerShops||[]))fail('Campaign changed. Refresh and save again.');
   const reward=rewardRule({reward:req.body.reward===undefined?old.reward:req.body.reward});
   const milestone=qualifyingPurchaseNumber({qualifyingPurchaseNumber:req.body.qualifyingPurchaseNumber===undefined?old.qualifyingPurchaseNumber:req.body.qualifyingPurchaseNumber});
   const settings={active:req.body.active===true,shops,triggerShops,reward,qualifyingPurchaseNumber:milestone,schemaVersion:4,updatedAt:new Date().toISOString()};
   if(settings.active&&!configurationReady(settings))fail('Select purchase-trigger shops and a different redemption shop for each. Coupons cannot be used at the purchase shop.');
   tx.set(ref,settings);
  });res.json({success:true});
 }));
 app.post('/api/merchant/shop-coupons/verify',auth,merchantRole,wrap(async(req,res)=>{
  const customerCode=String(req.body.customerCode||'');const uuid=/^[a-f0-9-]{36}$/i.test(customerCode);const found=await supabase.from('customers').select('id').eq(uuid?'id':'customer_code',customerCode).maybeSingle();if(found.error)throw found.error;if(!found.data)fail('Customer not found.');
  const {coupon}=await require('./checkout-coupon.cjs').inspect({database,code:req.body.code,merchantId:req.auth.profile.merchant_id,customerId:found.data.id,bill:Number(req.body.billAmount),discount:Number(req.body.regularDiscount||0)});
  res.json({valid:true,value:Math.min(Number(coupon.value??100),Math.max(0,Math.round((Number(req.body.billAmount)-Number(req.body.regularDiscount||0))*100)/100)),merchantName:coupon.merchantName,expiresAt:coupon.expiresAt});
 }));
 const display=c=>{if(!c)return null;const expiresAt=c.expiresAt||new Date(Date.parse(c.issuedAt)+7*86400000).toISOString();const expired=Date.parse(expiresAt)<=Date.now();return {value:c.value,revealed:!!c.revealed,issuedAt:c.issuedAt,code:c.code,merchantName:c.merchantName,merchantId:c.merchantId,...(c.revealed?{redeemAt:{merchantId:c.merchantId,name:c.merchantName},qrPayload:JSON.stringify({type:'ae-shop-coupon',version:1,code:c.code})}:{}),expiresAt,status:c.status==='redeemed'?'redeemed':c.status==='processing'?'processing':expired?'expired':'available',...(!c.revealed?{code:undefined,merchantName:undefined,merchantId:undefined}:{})};};
 app.get('/api/customer/shop-coupon',customerAuth,wrap(async(req,res)=>{const db=await database(),doc=await db.collection('ae_shop_coupons').doc(req.customer.id).get();res.json({coupon:display(doc.data())});}));
 app.post('/api/customer/shop-coupon/reveal',customerAuth,wrap(async(req,res)=>{const db=await database(),ref=db.collection('ae_shop_coupons').doc(req.customer.id);const coupon=await db.runTransaction(async tx=>{const doc=await tx.get(ref);if(!doc.exists)fail('No coupon is available.');const c=doc.data();if(display(c).status!=='available')fail('This coupon is no longer available.');tx.update(ref,{revealed:true,revealedAt:new Date().toISOString()});return {...c,revealed:true};});res.json({coupon:display(coupon)});}));
 app.post('/api/merchant/shop-coupons/redeem',auth,merchantRole,wrap(async(req,res)=>{const code=String(req.body.code||'').trim(),bill=Number(req.body.billAmount);if(!/^[a-f0-9]{32}$/.test(code)||!Number.isFinite(bill)||bill<1)fail('Enter the coupon code and a valid bill amount.');const db=await database();const result=await db.runTransaction(async tx=>{const index=await tx.get(db.collection('ae_coupon_codes').doc(code));if(!index.exists)fail('Coupon not found.');if(index.data().manualCouponId)fail('Open this coupon checkout link to redeem it with a purchase.');const ref=db.collection('ae_shop_coupons').doc(index.data().customerId),doc=await tx.get(ref),coupon=doc.data();if(!coupon||coupon.merchantId!==req.auth.profile.merchant_id)fail('This coupon is valid only at its selected shop.');if(coupon.qualifyingMerchantId===req.auth.profile.merchant_id)fail('This coupon cannot be used at the shop where it was earned.');if(coupon.status==='processing')fail('This coupon has a checkout in progress. Retry that checkout.');if(coupon.status==='redeemed')fail('This coupon has already been redeemed.');if(display(coupon).status==='expired')fail('This coupon has expired.');if(!coupon.revealed)fail('Ask the customer to scratch and reveal the coupon first.');const value=require('./checkout-coupon.cjs').couponValue(coupon);if(bill<value)fail('Bill must be at least ₹'+value+'.');tx.update(ref,{status:'redeemed',redeemedAt:new Date().toISOString(),redeemedBy:req.auth.profile.id,billAmount:bill,amountPayable:Math.round((bill-value)*100)/100});return {discount:value,amountPayable:Math.round((bill-value)*100)/100};});res.json({success:true,...result});}));
}
module.exports={registerShopCoupons,issueCoupon,configurationReady,rewardRule,pickReward,qualifyingPurchaseNumber};
