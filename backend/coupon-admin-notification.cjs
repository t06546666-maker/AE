const crypto=require('node:crypto');
// A deterministic inbox item makes checkout retries safe. Notification failures
// must never turn an already-completed purchase into a checkout failure.
async function notifyAdminCouponRedemption({database,supabase,code,push}){
 if(!/^[a-f0-9]{32}$/.test(String(code||'')))return;
 try{
  const db=await database(),index=await db.collection('ae_coupon_codes').doc(code).get();
  const entry=index.data();if(!entry?.manualCouponId)return;
  const snap=await db.collection('ae_customer_manual_coupons').doc(entry.customerId).collection('coupons').doc(entry.manualCouponId).get();
  const coupon=snap.data();if(coupon?.status!=='redeemed')return;
  const admins=await supabase.from('profiles').select('id,push_token,push_enabled').eq('role','admin');
  if(admins.error)throw Error('Admin recipients unavailable');
  const discount=Number(coupon.couponDiscount??coupon.value),time=new Date(coupon.redeemedAt);
  const title='Customer coupon redeemed';
  const body=`${coupon.customerName||'Customer'} used ₹${discount.toLocaleString('en-IN')} at ${coupon.merchantName||'the selected shop'} on ${time.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})}.`;
  const id='coupon-redeemed-'+crypto.createHash('sha256').update(code).digest('hex');
  const data={type:'coupon_redeemed',url:'/shop-coupons',orderId:String(coupon.redeemedOrderId||''),merchantId:String(coupon.merchantId||''),couponValue:String(coupon.value),couponDiscount:String(discount),redeemedAt:coupon.redeemedAt};
  await Promise.all((admins.data||[]).map(async profile=>{
   const ref=db.collection('ae_profile_notification_inboxes').doc(profile.id).collection('items').doc(id);
   const created=await db.runTransaction(async tx=>{
    if((await tx.get(ref)).exists)return false;
    tx.set(ref,{title,body,target_url:data.url,event_type:data.type,entity_id:data.orderId||code,read_at:null,created_at:coupon.redeemedAt,customer_id:entry.customerId,merchant_id:coupon.merchantId,coupon_value:Number(coupon.value),coupon_discount:discount});return true;
   });
   if(created&&push)try{await push(profile,title,body,data);}catch{console.warn('Coupon admin push unavailable; saved in admin inbox');}
  }));
 }catch{console.warn('Coupon admin notification unavailable; checkout remains completed');}
}
module.exports={notifyAdminCouponRedemption};
