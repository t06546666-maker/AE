const {accountingOrders}=require('./report-order-accounting.cjs');
async function customerPurchaseActivity(db,orders,database){
 const rows=await accountingOrders(db,orders,database);
 return rows.map(o=>({id:o.id,created_at:o.created_at,type:'earn',merchant_name:o.merchants?.name,
  amount:o.customerPayable??o.billTotal,billTotal:o.billTotal,customerPayable:o.customerPayable,
  merchantDiscount:o.shopDiscount,aeDiscount:o.campaignDiscount,couponDiscount:o.couponDiscount,
  totalDiscount:o.accountingDetailsRecorded?Math.round((o.billTotal-o.customerPayable)*100)/100:null,
  accountingDetailsRecorded:o.accountingDetailsRecorded,paymentStatus:o.paymentStatus,
  points:o.points_earned??o.reward_points}));
}
module.exports={customerPurchaseActivity};
