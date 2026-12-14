const assert=require('node:assert/strict');
const express=require('express');
const ExcelJS=require('exceljs');
const {registerMerchantDailyReport,bounds,workbookBuffer,hash}=require('../backend/merchant-daily-report.cjs');
(async()=>{
 assert.equal(new Date(bounds('2026-12-07').start).toISOString(),'2026-12-06T18:30:00.000Z');
 assert.throws(()=>bounds('2026-02-30'));
 const grants=new Map();
 const store={collection(name){assert.equal(name,'ae_daily_report_links');return{doc(id){return{async set(value){grants.set(id,value)},async get(){return{exists:grants.has(id),data:()=>grants.get(id)}}}}}}};
 const db={from(name){assert.equal(name,'active_merchants');return{select(){return this},eq(k,v){assert.equal(v,'own-shop');return this},async maybeSingle(){return{data:{id:'own-shop'}}}}}};
 const app=express();app.use(express.json());
 registerMerchantDailyReport(app,{db,database:async()=>store,auth(req,res,next){req.auth={profile:{role:req.get('Role')||'merchant',merchant_id:'own-shop'}};next()}});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base=`http://127.0.0.1:${server.address().port}`;
 try{
  let r=await fetch(base+'/api/reports/daily/sample.xlsx');assert.equal(r.status,200);
  const w=new ExcelJS.Workbook();await w.xlsx.load(Buffer.from(await r.arrayBuffer()));assert.equal(w.worksheets.length,2);assert.equal(w.worksheets[0].getCell('B8').value,'Sample Customer');
  r=await fetch(base+'/api/merchant/daily-report-links',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({merchantId:'someone-else',date:'2026-12-07'})});
  assert.equal(r.status,200);const link=await r.json();const token=link.url.split('/').pop();assert.equal(grants.get(hash(token)).merchantId,'own-shop');assert(!grants.has(token));
  r=await fetch(base+'/api/merchant/daily-report-links',{method:'POST',headers:{'Content-Type':'application/json',Role:'counter_staff'},body:'{}'});assert.equal(r.status,403);
  r=await fetch(base+'/api/reports/daily/'+'a'.repeat(64));assert.equal(r.status,410);
  grants.get(hash(token)).expiresAt=Date.now()-1;r=await fetch(base+'/api/reports/daily/'+token);assert.equal(r.status,410);
  grants.get(hash(token)).expiresAt=Date.now()+10000;grants.get(hash(token)).revoked=true;r=await fetch(base+'/api/reports/daily/'+token);assert.equal(r.status,410);
  const data={name:'Test',date:'2026-12-07',customers:[],orders:[],vehicles:[{name:'=HYPERLINK("bad")',phone:'0012345678',plate:'KL01TEST',testDate:'2026-12-07',expiryDate:'2027-12-07'}],bookings:[{customerName:'Test',services:[{name:'Hair'},{name:'Beard'}],stylistName:'Stylist A',date:'2026-12-07',startTime:'10:00',endTime:'11:00',status:'confirmed'}]};
  const categoryWorkbook=new ExcelJS.Workbook();await categoryWorkbook.xlsx.load(await workbookBuffer(data));
  assert.equal(categoryWorkbook.getWorksheet('Vehicle records').getCell('B8').type,ExcelJS.ValueType.String);
  assert.equal(categoryWorkbook.getWorksheet('Vehicle records').getCell('C8').value,'0012345678');
  assert.equal(categoryWorkbook.getWorksheet('Slots for report date').getCell('D8').value,'Hair, Beard');
  console.log('Daily report checks passed: category sheets, safe text, owner scope, expiry, revocation, sample download, India date bounds.');
 }finally{server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
