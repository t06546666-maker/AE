const {normalizedCode,couponRef,validate,couponValue}=require('./checkout-coupon.cjs');
function registerCounterCoupons(app,{staffAuth,ready,database,subscriptionAccess}){
 app.post('/api/counter/requests/:id/coupon',staffAuth,ready,async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{
   if(!/^[a-zA-Z0-9]{20}$/.test(req.params.id))throw Error('Invalid checkout.');
   await subscriptionAccess(req.counter.merchantId,'/api/merchant/shop-coupons');
   const code=req.body.code===null?null:normalizedCode(req.body.code),db=await database(),ref=db.collection('ae_shop_requests').doc(req.params.id);
   const result=await db.runTransaction(async tx=>{
    const [snapshot,staff,settings]=await Promise.all([tx.get(ref),tx.get(db.collection('ae_counter_staff').doc(req.counter.id)),tx.get(db.collection('ae_counter_settings').doc(req.counter.merchantId))]);
    if(!staff.exists||!staff.data().enabled||staff.data().mustChangePassword||staff.data().version!==req.counter.version||staff.data().merchantId!==req.counter.merchantId||!settings.data()?.enabled)throw Error('Staff access changed. Refresh checkout.');
    const row=snapshot.data();
    if(!row||row.merchantId!==req.counter.merchantId||!row.counterFlow||row.status!=='pending'||row.awaitingStaffAmount||row.expiresAt<=Date.now()||row.revision!==Number(req.body.revision))throw Error('Checkout changed. Refresh before applying a coupon.');
    let value=0;
    if(code){const index=await tx.get(db.collection('ae_coupon_codes').doc(code));if(!index.exists)throw Error('Coupon not found.');const doc=await tx.get(couponRef(db,index.data()));const coupon={...doc.data(),customerId:index.data().customerId};validate(coupon,{merchantId:row.merchantId,customerId:row.customerId,bill:row.amount,discount:row.quote.discountAmount});value=couponValue(coupon);}
    const changes={couponCode:code,couponValue:value,revision:row.revision+1};tx.update(ref,changes);
    const {customerId,policy,...safe}={...row,...changes};return{request:{id:ref.id,...safe},value};
   });res.json(result);
  }catch(e){res.status(e.status||409).json({error:e.message||'Could not apply coupon.'});}
 });
}
module.exports={registerCounterCoupons};
