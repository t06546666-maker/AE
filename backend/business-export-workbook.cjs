const ExcelJS = require('exceljs');
const currency = '#,##0.00';
function populate(workbook, report, streaming = false) {
  workbook.creator = 'AE';
  function sheet(name, columns, rows) {
    const ws = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = columns.map(([header, key, width = 20, numeric = false]) => ({ header, key, width, ...(numeric ? { style: { numFmt: currency } } : {}) }));
    const heading = ws.getRow(1); heading.font = { bold: true, color: { argb: 'FFFFFFFF' } }; heading.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF193B72' } };
    if (streaming) heading.commit();
    for (const value of rows) { const row = ws.addRow(value); if (streaming) row.commit(); }
    ws.autoFilter = { from: 'A1', to: { row: 1, column: columns.length } };
    if (streaming) ws.commit();
  }
  const s = report.summary;
  sheet('Summary', [['Metric','metric',42],['Value','value',36]], [
    ['Report scope',report.scope.merchantName || 'All merchants'],['From',report.range.from.toISOString()],['To (exclusive)',report.range.to.toISOString()],['Generated at',report.generatedAt],
    ['Total orders',s.totalOrders],['Total customers added',s.totalCustomers],
    ['Bill total (INR)',s.totalBillAmount],['Merchant discount (INR)',s.totalShopDiscount],
    ['AE-funded coupons (INR)',s.totalAeCoupons],['AE discount (INR)',s.totalCampaignDiscount],
    ['AE contribution (INR)',s.totalAeContribution],['Merchant sales (INR)',s.totalMerchantSales],
    ['Customer payable — recorded details (INR)',s.totalCustomerPayable],['Points issued',s.totalPointsIssued],
    ['Retained customers',s.retainedCustomers],['Returning visits',s.returningVisits],
    ['Orders missing saved discount details',s.missingAccountingDetails],['Orders missing reliable saved reward rate',s.missingRewardRates],
    ['Accounting rule','AE-funded coupons and campaign discounts do not reduce merchant sales.'],
    ['Historical records','Missing historical rates/discounts are not inferred from current settings or earned points.'],
    ['Payment note','Customer payable and AE contribution are accounting amounts, not bank-credit or settlement verification.'],
  ]);
  if (['all','orders','summary'].includes(report.section)) sheet('Daily Sales', [
    ['Date (IST)','date',16],['Orders','orders',12],['Bill total (INR)','totalBillAmount',20,true],['Merchant discount (INR)','totalShopDiscount',20,true],['AE coupons (INR)','totalAeCoupons',20,true],['AE discount (INR)','totalCampaignDiscount',20,true],['AE contribution (INR)','totalAeContribution',22,true],['Merchant sales (INR)','totalMerchantSales',22,true],['Customer payable (INR)','totalCustomerPayable',23,true],['Points issued','pointsIssued',16,true],['Missing discount details','missingAccountingDetails',25],
  ], report.dailySales || []);
  if (['all','orders'].includes(report.section)) sheet('Orders', [
    ['Order No','orderNo',24],['Customer ID','customerId',22],['Customer','customer',26],['Phone','phone',18],['Email','email',30],['Merchant','merchant',30],
    ['Bill total (INR)','amount',20,true],['Customer payable (INR)','customerPayable',23,true],['Customer payment received (INR)','customerPaidAmount',28,true],['Payment status','paymentStatus',18],['Merchant discount (INR)','shopDiscount',20,true],['AE coupon (INR)','couponDiscount',20,true],['AE discount (INR)','campaignDiscount',20,true],['AE contribution (INR)','aeContribution',22,true],['Merchant sales (INR)','merchantSalesAmount',22,true],
    ['Points per INR 100','earningPointsPer100',22],['Points earned','pointsEarned',18,true],['Discount details recorded','accountingDetailsRecorded',25],['Source','source',18],['Returning','returning',14],['WhatsApp status','whatsappStatus',18],['Date/time (IST)','createdAt',26],
  ], report.orders.map(row => ({...row,customerPaidAmount:row.customerPaidAmount??'Not confirmed',earningPointsPer100:row.earningPointsPer100 ?? 'Not recorded',shopDiscount:row.shopDiscount ?? 'Not recorded',couponDiscount:row.couponDiscount ?? 'Not recorded',campaignDiscount:row.campaignDiscount ?? 'Not recorded',aeContribution:row.aeContribution ?? 'Not recorded',customerPayable:row.customerPayable ?? 'Not recorded',accountingDetailsRecorded:row.accountingDetailsRecorded?'Yes':'No',createdAt:new Date(row.createdAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})})));
  if (['all','points'].includes(report.section)) sheet('Customer Points', [
    ['Customer ID','customerId',22],['Name','name',26],['Phone','phone',18],['Email','email',30],['Merchant','merchant',30],['Current points at shop','totalPoints',22,true],['Selected orders','selectedOrders',18],['Selected points issued','selectedPoints',23,true],['Selected merchant sales (INR)','selectedSales',28,true],['Lifetime orders','lifetimeOrders',18],['Lifetime merchant sales (INR)','lifetimeSales',28,true],['Retained','retained',14],['Registered date','registeredAt',26],
  ],report.customers);
  if (['all','merchants'].includes(report.section) && report.merchants.length) sheet('Merchants', [
    ['Merchant','name',30],['Email','email',30],['Phone','phone',18],['Customers','customers',16],['Orders','orders',14],['Points issued','pointsIssued',18,true],['Merchant sales (INR)','totalMerchantSales',24,true],['AE contribution (INR)','totalAeContribution',24,true],['Retained customers','retainedCustomers',22],['Joined date','joinedAt',26],
  ],report.merchants);
}
async function create(report) { const workbook = new ExcelJS.Workbook(); populate(workbook, report); return workbook.xlsx.writeBuffer(); }
async function stream(report, output) { const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: true, useSharedStrings: true }); populate(workbook, report, true); await workbook.commit(); }
module.exports = { create, stream };
