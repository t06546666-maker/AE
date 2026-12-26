async function notifyCounterCheckout({database,sendPush},merchantId,requestId,payable) {
  const db=await database(),settings=await db.collection('ae_counter_settings').doc(merchantId).get();
  if(settings.data()?.enabled!==true)return {eligible:0,accepted:0};
  const snapshot=await db.collection('ae_counter_staff').where('merchantId','==',merchantId).get();
  const staff=snapshot.docs.map(d=>d.data()).filter(s=>s.enabled===true&&!s.mustChangePassword&&s.push_enabled===true&&typeof s.push_token==='string'&&s.push_token.trim());
  const results=await Promise.allSettled(staff.map(s=>sendPush(s.push_token,'Payment confirmation needed',`Check receipt of ₹${Number(payable).toFixed(2)} before confirming this checkout.`,{url:'/counter?request='+requestId,type:'shop_checkout',requestId})));
  return {eligible:staff.length,accepted:results.filter(r=>r.status==='fulfilled'&&r.value!==false&&r.value?.success!==false).length};
}
module.exports={notifyCounterCheckout};

async function notifyCheckoutRecorded({database,sendPush,pushMerchant},merchantId,requestId,payable) {
  const db=await database(),settings=await db.collection('ae_counter_settings').doc(merchantId).get();
  if(settings.data()?.enabled===true){
    const snapshot=await db.collection('ae_counter_staff').where('merchantId','==',merchantId).get();
    const tokens=[...new Set(snapshot.docs.map(d=>d.data()).filter(s=>s.enabled===true&&!s.mustChangePassword&&s.push_enabled===true&&typeof s.push_token==='string'&&s.push_token.trim()).map(s=>s.push_token))];
    if(tokens.length){
      const results=await Promise.allSettled(tokens.map(token=>sendPush(token,'Checkout recorded',`Customer amount: ₹${Number(payable).toFixed(2)}. Cash/UPI is paid directly to the shop. No confirmation required.`,{url:'/counter?view=checkout&checkout='+requestId,type:'shop_checkout_recorded',requestId})));
      const accepted=results.filter(r=>r.status==='fulfilled'&&r.value!==false&&r.value?.success!==false).length;
      return {audience:'counter_staff',eligible:tokens.length,accepted,failed:accepted===0};
    }
  }
  const result=await pushMerchant(merchantId,'Checkout recorded',`Customer amount: ₹${Number(payable).toFixed(2)}. Cash/UPI is paid directly to your shop. No confirmation required.`,{url:'/orders',type:'shop_checkout_recorded',requestId});
  return {audience:'merchant',fallback:settings.data()?.enabled===true,result:result||{unknown:true},failed:result===false||result?.success===false};
}
module.exports.notifyCheckoutRecorded=notifyCheckoutRecorded;
