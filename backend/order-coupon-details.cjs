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
   details.set(order.id,{couponUsed:!!row.couponCode||coupon>0,couponDiscount:coupon,campaignDiscount:campaign,aeContribution:campaign,regularDiscount:regular,merchantDiscount:Math.round((regular+coupon)*100)/100,merchantSalesAmount:Math.round((total-regular-coupon)*100)/100,discount:Math.round((coupon+regular+campaign)*100)/100,payable:Math.round((total-coupon-regular-campaign)*100)/100,couponCode:typeof row.couponCode==='string'?row.couponCode:null});
  });
 }
 return details;
}
module.exports={orderCouponDetails};
