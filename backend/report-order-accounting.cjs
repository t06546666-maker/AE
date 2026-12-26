const { orderRewardDetails } = require('./order-reward-details.cjs');
const { orderCouponDetails } = require('./order-coupon-details.cjs');
const { salesAmount } = require('./net-sales.cjs');
const rupees = value => Math.round(Number(value || 0) * 100) / 100;
async function accountingOrders(db, orders, database) {
  const [rewards, bills] = await Promise.all([orderRewardDetails(db, orders), orderCouponDetails(database, orders)]);
  return orders.map(order => {
    const reward = rewards.get(order.id), bill = bills.get(order.id), total = Number(order.amount || 0);
    const recorded = Boolean(bill || typeof reward?.discountAmount === 'number');
    const rate = reward?.earningPointsPer100 ?? bill?.earningPointsPer100 ?? null;
    const merchantSales = bill?.merchantSalesAmount ?? salesAmount(order, reward);
    const shopDiscount = bill?.regularDiscount ?? reward?.discountAmount ?? null;
    return { ...order, billTotal: total, merchantSalesAmount: merchantSales,
      shopDiscount, couponDiscount: bill?.couponDiscount ?? null,
      aeCouponContribution: bill?.aeCouponContribution ?? null,
      campaignDiscount: bill?.campaignDiscount ?? null,
      aeContribution: bill?.aeContribution ?? null,
      customerPayable: bill?.payable ?? (recorded ? rupees(total - (shopDiscount || 0)) : null),
      paymentStatus:bill?.paymentStatus||'not_recorded',customerPaidAmount:bill?.customerPaidAmount??null,
      earningPointsPer100: typeof rate === 'number' && Number.isFinite(rate) ? rate : null,
      accountingDetailsRecorded: recorded,
    };
  });
}
function accountingTotals(orders) {
  const sum = key => rupees(orders.reduce((n, row) => n + Math.round(Number(row[key] || 0) * 100), 0) / 100);
  return { totalBillAmount: sum('billTotal'), totalMerchantSales: sum('merchantSalesAmount'),
    totalShopDiscount: sum('shopDiscount'), totalAeCoupons: sum('aeCouponContribution'),
    totalCampaignDiscount: sum('campaignDiscount'), totalAeContribution: sum('aeContribution'),
    totalCustomerPayable: sum('customerPayable'),
    missingAccountingDetails: orders.filter(row => !row.accountingDetailsRecorded).length,
    missingRewardRates: orders.filter(row => row.earningPointsPer100 == null).length,
  };
}
function dailyAccounting(orders) {
  const groups = new Map();
  for (const row of orders) {
    const time = Date.parse(row.created_at); if (!Number.isFinite(time)) throw Error('An order has an invalid report date.');
    const day = new Date(time + 330 * 60000).toISOString().slice(0, 10);
    if (!groups.has(day)) groups.set(day, []); groups.get(day).push(row);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([date, rows]) => ({ date, orders: rows.length, ...accountingTotals(rows), pointsIssued: rupees(rows.reduce((sum,row) => sum + Number(row.reward_points || 0),0)) }));
}
module.exports = { accountingOrders, accountingTotals, dailyAccounting };
