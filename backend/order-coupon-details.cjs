// Read saved checkout bills, never infer coupon use from points or today's offers.
async function orderCouponDetails(database,orders){
 const details=new Map();if(!orders.length)return details;
 const db=await database();
 for(let offset=0;offset<orders.length;offset+=100){
  const batch=orders.slice(offset,offset+100);
  const docs=await db.getAll(...batch.map(o=>db.collection('ae_checkout_bills').doc(o.id)));
  docs.forEach((doc,i)=>{
   if(!doc.exists)return;const row=doc.data(),order=batch[i];
   if(row.merchantId!==order.merchant_id)return;
   const coupon=Number(row.couponDiscount||0),campaign=Number(row.campaignDiscount||0),total=Number(row.total),discount=Number(row.discount),regular=Number(row.regularDiscount??(discount-coupon-campaign));
   if((order.amount!==undefined&&Math.abs(Number(order.amount)-total)>0.001)||Math.abs(discount-coupon-regular-campaign)>0.001||![coupon,campaign,total,discount,regular].every(Number.isFinite)||coupon<0||campaign<0||regular<0||coupon+regular+campaign>total)return;
   // Existing AE-issued coupons are funded by AE. An explicitly merchant-funded
   // coupon remains a shop expense; never deduct AE funding from shop sales.
   const couponFunding=row.couponFunding==='merchant'?'merchant':'ae',aeCouponContribution=couponFunding==='ae'?coupon:0;
   const merchantDiscount=Math.round((regular+(couponFunding==='merchant'?coupon:0))*100)/100;
   const paymentStatus=row.paymentStatus==='paid'?'paid':row.paymentStatus==='pending'?'pending':row.paymentStatus==='unverified'?'unverified':'not_recorded';
   details.set(order.id,{paymentStatus,customerPaidAmount:paymentStatus==='paid'?Math.round((total-coupon-regular-campaign)*100)/100:null,couponUsed:!!row.couponCode||coupon>0,couponDiscount:coupon,couponFunding,aeCouponContribution,campaignDiscount:campaign,aeContribution:Math.round((campaign+aeCouponContribution)*100)/100,regularDiscount:regular,merchantDiscount,merchantSalesAmount:Math.round((total-merchantDiscount)*100)/100,discount:Math.round((coupon+regular+campaign)*100)/100,payable:Math.round((total-coupon-regular-campaign)*100)/100,couponCode:typeof row.couponCode==='string'?row.couponCode:null,earningPointsPer100:typeof row.earningPointsPer100==='number'?row.earningPointsPer100:null});
  });
 }
 return details;
}
module.exports={orderCouponDetails};
