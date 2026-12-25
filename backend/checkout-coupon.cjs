const crypto = require('node:crypto');
function reject(message, status=400) { const error=Error(message);error.status=status;throw error; }
function normalizedCode(value) { const code=String(value||'').trim().toLowerCase();if(!/^[a-f0-9]{32}$/.test(code))reject('Enter a valid coupon code.');return code; }
function couponRef(db,index){return index.manualCouponId?db.collection('ae_customer_manual_coupons').doc(index.customerId).collection('coupons').doc(index.manualCouponId):db.collection('ae_shop_coupons').doc(index.customerId);}
function couponValue(coupon){const value=Number(coupon.value??100);if(!Number.isFinite(value)||value<0||value>100000)reject('Invalid coupon value.');return value;}
function validate(coupon,{merchantId,customerId,bill,discount=0}) {
 if(!coupon||coupon.merchantId!==merchantId)reject('This coupon is valid only at its selected shop.');
 if(coupon.qualifyingMerchantId===merchantId)reject('This coupon cannot be used at the shop where it was earned.');
 if(!coupon.revealed)reject('Ask the customer to scratch and reveal the coupon first.');
 if(customerId&&coupon.customerId!==customerId)reject('This coupon belongs to a different customer.');
 if(coupon.status==='redeemed')reject('This coupon has already been used.');
 if(coupon.status==='processing')reject('This coupon has a checkout in progress. Retry that checkout.',409);
 if(!Number.isFinite(Date.parse(coupon.expiresAt))||Date.parse(coupon.expiresAt)<=Date.now())reject('This coupon has expired.');
 if(!Number.isFinite(bill)||bill<couponValue(coupon)||Math.abs(bill*100-Math.round(bill*100))>0.00001)reject('A coupon needs a bill of at least ₹'+couponValue(coupon)+' with up to two decimal places.');
 if(!Number.isFinite(discount)||discount<0||discount>bill)reject('Enter a valid regular discount.');
}
async function inspect({database,code,...args}) {
 code=normalizedCode(code);const db=await database();const index=await db.collection('ae_coupon_codes').doc(code).get();if(!index.exists)reject('Coupon not found.');
 const customerId=index.data().customerId,ref=couponRef(db,index.data()),doc=await ref.get();const coupon={...doc.data(),customerId};validate(coupon,args);return {code,coupon,ref,db};
}
async function checkoutWithCoupon({database,code,merchantId,customerId,bill,discount,rate,pointsToRedeem,operationKey,context=null,run}) {
 code=normalizedCode(code);if(!operationKey)reject('Refresh checkout and retry.');const db=await database(),index=await db.collection('ae_coupon_codes').doc(code).get();if(!index.exists)reject('Coupon not found.');
 const ref=couponRef(db,index.data()),signature=crypto.createHash('sha256').update(JSON.stringify([customerId,merchantId,bill,discount,rate,pointsToRedeem,operationKey,context])).digest('hex');let value=100;
 const previous=await db.runTransaction(async tx=>{const doc=await tx.get(ref),coupon={...doc.data(),customerId:index.data().customerId};value=couponValue(coupon);
  if(['processing','redeemed'].includes(coupon.status)&&coupon.checkoutSignature===signature)return coupon.checkoutResult||null;
  validate(coupon,{merchantId,customerId,bill,discount});tx.update(ref,{status:'processing',checkoutSignature:signature,checkoutOperationKey:operationKey,checkoutStartedAt:new Date().toISOString()});return null;
 });
 const couponDiscount=Math.min(value,Math.round((bill-discount)*100)/100);
 if(previous)return {...previous,couponDiscount,couponReplay:true};
 // Always use the atomic, idempotent points RPC. Never fall back to legacy checkout.
 let result;try{result=await run('coupon-'+code);}catch{reject('Coupon checkout is pending confirmation. Retry this same checkout.',503);}
 if(result.error||!result.data?.[0]){
  // Only definitive database failures can release the reservation. Network failures
  // remain recoverable under the same operation key, preventing double purchases.
  if(/^(P0001|P0002|22023|23514|42501|PGRST202)$/.test(result.error?.code||'')&&!/idempotency|request key.*different transaction/i.test(result.error?.message||''))await db.runTransaction(async tx=>{const doc=await tx.get(ref);if(doc.data()?.checkoutSignature===signature&&doc.data()?.status==='processing')tx.update(ref,{status:'available',checkoutSignature:null,checkoutOperationKey:null});});
  reject(result.error?.message||'Checkout could not be completed. Retry this same checkout.',503);
 }
 try{await db.runTransaction(async tx=>{const doc=await tx.get(ref),coupon=doc.data();if(coupon?.checkoutSignature!==signature)reject('Coupon checkout requires review.',409);tx.update(ref,{status:'redeemed',redeemedAt:new Date().toISOString(),redeemedOrderId:result.data[0].order_id||result.data[0].id,checkoutResult:JSON.parse(JSON.stringify(result)),billAmount:bill,couponDiscount,amountPayable:Math.max(0,Math.round((bill-discount-couponDiscount)*100)/100)});});}catch{reject('Purchase recorded; coupon confirmation is pending. Retry this same checkout.',503);}
 return {...result,couponDiscount};
}
module.exports={normalizedCode,validate,inspect,checkoutWithCoupon,couponRef,couponValue};
