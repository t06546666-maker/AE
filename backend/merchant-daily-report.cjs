// Opaque, expiring bearer links. No customer data or merchant identifiers in URLs.
const crypto = require('node:crypto');
const ExcelJS = require('exceljs');
const BASE = 'https://affiliateae.co.in/api/reports/daily/';
const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
const hash = token => crypto.createHash('sha256').update(token).digest('hex');
function bounds(date) {
  if (!validDate(date)) throw Error('Invalid report date');
  const start = Date.parse(date+'T00:00:00+05:30');
  return {start, end:start+86400000};
}
async function rowsFor(db, table, fields, merchantId, date) {
  const {start,end}=bounds(date), rows=[];
  for(let offset=0;offset<10000;offset+=1000){
    const r=await db.from(table).select(fields).eq('merchant_id',merchantId)
      .gte('created_at',new Date(start).toISOString()).lt('created_at',new Date(end).toISOString())
      .order('created_at').order('id').range(offset,offset+999);
    if(r.error)throw Error('Daily report data unavailable');
    rows.push(...r.data); if(r.data.length<1000)return rows;
  }
  throw Error('Daily report exceeds export limit');
}
async function reportData(db, database, merchantId, date) {
  const shop=await db.from('active_merchants').select('id,name,merchant_categories(name)').eq('id',merchantId).maybeSingle();
  if(shop.error||!shop.data)throw Error('Shop unavailable');
  const [customers,orders]=await Promise.all([
    rowsFor(db,'customers','id,name,phone,created_at',merchantId,date),
    rowsFor(db,'orders','id,order_no,created_at,customers(name,phone)',merchantId,date)
  ]);
  const result={name:shop.data.name,date,customers,orders};
  const category=shop.data.merchant_categories?.name||'';
  const store=await database();
  if(/puc|pol{1,2}ution|emission/i.test(category)){
    const {start,end}=bounds(date);
    const snap=await store.collection('ae_puc_shops').doc(merchantId).collection('registrations').where('createdAt','>=',start).where('createdAt','<',end).limit(10001).get();
    if(snap.size>10000)throw Error('Daily report exceeds export limit');
    result.vehicles=snap.docs.map(d=>d.data()).filter(r=>r.status==='completed'&&r.testAccount!==true);
  }
  if(/salon|beauty/i.test(category)){
    const snap=await store.collection('ae_salon_bookings').where('merchantId','==',merchantId).where('date','==',date).limit(10001).get();
    if(snap.size>10000)throw Error('Daily report exceeds export limit');
    result.bookings=snap.docs.map(d=>d.data());
  }
  return result;
}
async function workbookBuffer(data) {
  const w=new ExcelJS.Workbook(); w.creator='AE';
  function sheet(name,headers,rows){
    const s=w.addWorksheet(name,{views:[{state:'frozen',ySplit:7,showGridLines:false}]});
    s.getCell('B2').value='Your daily report';s.getCell('B2').font={name:'Calibri',size:14,bold:true};
    s.getCell('B3').value=data.name; s.getCell('B4').value='Report date: '+data.date+' (India time)';
    s.getCell('B5').value=`Customers added: ${data.customers.length} | Transactions recorded: ${data.orders.length}`;
    s.getRow(7).values=[null,...headers];
    rows.forEach(row=>s.addRow([null,...row.map(v=>v==null?'':String(v))]));
    s.getColumn(1).width=3;
    headers.forEach((h,i)=>{const c=s.getColumn(i+2);c.width=Math.min(38,Math.max(18,h.length+3));c.alignment={vertical:'middle',wrapText:true};});
    s.getRow(7).height=30;s.getRow(7).font={bold:true};
    s.getRow(7).eachCell(c=>{c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE5E7EB'}};});
    s.pageSetup={orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'1:7'};
  }
  sheet('Customers added',['Customer name','Mobile number'],data.customers.map(r=>[r.name,r.phone]));
  sheet('Transactions',['Reference','Customer name','Mobile number','Recorded at (India)'],data.orders.map(r=>{const c=Array.isArray(r.customers)?r.customers[0]:r.customers;return[r.order_no,c?.name,c?.phone,new Date(r.created_at).toLocaleString('en-GB',{timeZone:'Asia/Kolkata'})];}));
  if(data.vehicles)sheet('Vehicle records',['Customer name','Mobile number','Vehicle registration','PUC validity (days)','Test date','Expiry date'],data.vehicles.map(r=>[r.name,r.phone,r.plate,Math.round((Date.parse(r.expiryDate)-Date.parse(r.testDate))/86400000),r.testDate,r.expiryDate]));
  if(data.bookings)sheet('Slots for report date',['Customer name','Mobile number','Services','Stylist','Slot date','Start time','End time','Status'],data.bookings.map(r=>[r.customerName,r.customerPhone,(r.services||[]).map(s=>s.name).join(', '),r.stylistName||r.stylistPreference,r.date,r.startTime,r.endTime,r.status]));
  return Buffer.from(await w.xlsx.writeBuffer());
}
function registerMerchantDailyReport(app,{auth,db,database}){
  app.post('/api/merchant/daily-report-links',auth,async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    const profile=req.auth?.profile||{}, role=profile.role;
    if(!['merchant','admin'].includes(role))return res.status(403).json({error:'Merchant or admin access required.'});
    const merchantId=role==='admin'?String(req.body.merchantId||''):profile.merchant_id, date=String(req.body.date||'');
    if(!merchantId||!validDate(date)||date>new Date(Date.now()+19800000).toISOString().slice(0,10))return res.status(400).json({error:'Choose a valid shop and report date.'});
    try{
      const shop=await db.from('active_merchants').select('id').eq('id',merchantId).maybeSingle();
      if(shop.error||!shop.data)return res.status(404).json({error:'Shop unavailable.'});
      const token=crypto.randomBytes(32).toString('hex'),expiresAt=Date.now()+7*86400000;
      await (await database()).collection('ae_daily_report_links').doc(hash(token)).set({merchantId,date,expiresAt,createdAt:Date.now(),revoked:false});
      res.json({url:BASE+token,expiresAt:new Date(expiresAt).toISOString()});
    }catch{return res.status(503).json({error:'Report link unavailable. Please retry.'});}
  });
  app.get('/api/reports/daily/:token',async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Robots-Tag','noindex, nofollow');
    const token=String(req.params.token||'');
    if(token!=='sample.xlsx'&&!/^[a-f0-9]{64}$/.test(token))return res.status(404).send('Report link unavailable.');
    try{
      let data;
      if(token==='sample.xlsx')data={name:'Example shop - SAMPLE ONLY',date:'2026-12-07',customers:[{name:'Sample Customer',phone:'XXXXXXXX01'}],orders:[{order_no:'SAMPLE-001',created_at:'2026-12-07T10:00:00+05:30',customers:{name:'Sample Customer',phone:'XXXXXXXX01'}}]};
      else{
        const store=await database(),grant=await store.collection('ae_daily_report_links').doc(hash(token)).get(),g=grant.data();
        if(!grant.exists||g.revoked||!Number.isFinite(g.expiresAt)||g.expiresAt<=Date.now())return res.status(410).send('Report link expired or unavailable. Please request a new link.');
        data=await reportData(db,database,g.merchantId,g.date);
      }
      const file=await workbookBuffer(data);
      res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition',`attachment; filename="AE-Daily-Report-${data.date}.xlsx"`);res.send(file);
    }catch{return res.status(503).send('Report unavailable. Please retry later.');}
  });
}
module.exports={registerMerchantDailyReport,workbookBuffer,bounds,hash,reportData};
