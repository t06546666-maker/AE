const campaign = require('./campaign-discounts.cjs');

// Customer entry earns points; it does not redeem points or a shop coupon.
// Freeze the AE allowance before creating the purchase, using its retry key.
function prepare({database, merchantId, operationKey, amount, phone, rate, location}) {
  return campaign.prepare({database, merchantId, operationKey:'customer-entry-'+operationKey,
    bill:amount, regularDiscount:0, context:{phone,rate,location,source:'registration'}});
}

async function record({database, merchantId, purchase, amount, quote, rate}) {
  const orderId=String(purchase.order_id||purchase.id||'');
  if(!/^[a-zA-Z0-9_-]{1,150}$/.test(orderId))throw Error('Purchase reference unavailable.');
  const db=await database(),ref=db.collection('ae_checkout_bills').doc(orderId);
  const bill={customerId:purchase.customer_id,merchantId,merchantName:purchase.merchant_name||'your merchant',
    total:amount,regularDiscount:0,campaignDiscount:quote.campaignDiscount,campaignRevision:quote.revision,
    campaignFunding:'ae',couponFunding:'ae',couponDiscount:0,couponCode:null,aeCouponContribution:0,
    aeContribution:quote.campaignDiscount,discount:quote.campaignDiscount,payable:quote.payableBeforeCoupon,
    merchantSalesAmount:amount,earningPointsPer100:rate,paymentMode:'customer_entry',paymentStatus:'unverified',
    providerVerified:false,createdAt:Date.parse(purchase.created_at)||Date.now(),dismissed:true};
  return db.runTransaction(async tx=>{
    const old=await tx.get(ref);
    if(old.exists){
      const saved=old.data();
      if(saved.merchantId!==merchantId||saved.customerId!==purchase.customer_id||saved.total!==amount||saved.campaignDiscount!==quote.campaignDiscount)throw Error('Saved purchase details differ. Review the original purchase.');
      return {bill:saved,replay:true};
    }
    tx.set(ref,bill);return {bill,replay:false};
  });
}
module.exports={prepare,record};
