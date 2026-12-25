const {orderRewardDetails}=require('./order-reward-details.cjs');
function salesAmount(order,details){
 const gross=Number(order.amount||0),discount=details?.discountAmount;
 // Preserve legacy sales when no reliable checkout snapshot was recorded.
 return typeof discount==='number'&&Number.isFinite(discount)&&discount>=0&&discount<=gross
  ? Math.round((gross-discount)*100)/100:gross;
}
async function netOrders(db,orders,database){
 const details=await orderRewardDetails(db,orders);
 if(database){const bills=await require('./order-coupon-details.cjs').orderCouponDetails(database,orders);for(const [id,bill] of bills)details.set(id,{discountAmount:bill.merchantDiscount});}
 return orders.map(order=>({...order,amount:salesAmount(order,details.get(order.id))}));
}
async function netSales(db,orders,database){const rows=await netOrders(db,orders,database);return Math.round(rows.reduce((sum,row)=>sum+Math.round(row.amount*100),0))/100;}
function sixHourIntervals(orders){
 const labels=['12 AM–6 AM','6 AM–12 PM','12 PM–6 PM','6 PM–12 AM'];
 const hour=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',hourCycle:'h23'});
 return labels.map((label,i)=>{const rows=orders.filter(row=>Math.floor(Number(hour.format(new Date(row.created_at)))/6)===i);return {label,orders:rows.length,revenue:Math.round(rows.reduce((sum,row)=>sum+Math.round(Number(row.amount)*100),0))/100};});
}
module.exports={salesAmount,netSales,netOrders,sixHourIntervals};
