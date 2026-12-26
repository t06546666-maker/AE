const {historyRange}=require('./counter-history.cjs');
const MAX_EVENTS=20000;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function fail(message,status=400){throw Object.assign(Error(message),{status});}
function publicStaff(doc){const s=doc.data();return {id:doc.id,name:s.name||'Counter staff',phone:s.phone||'',merchantId:s.merchantId,merchantName:s.merchantName||'Unavailable shop',enabled:s.enabled===true,mustChangePassword:s.mustChangePassword===true,createdAt:s.createdAt||null};}
function eventRow(doc,merchantId){const e=doc.data(),row={id:doc.id,merchantId,staffId:e.staffId||'',staffName:e.staffName||'',action:e.action||'',customerName:e.customerName||'',customerCode:e.customerCode||'',createdAt:e.createdAt,orderId:e.orderId||null,requestId:e.requestId||null,reason:e.reason||'',onboardingClass:['new','existing'].includes(e.onboardingClass)?e.onboardingClass:'unknown'};for(const k of ['amount','discountAmount','payable','pointsToEarn','pointsToRedeem'])if(Number.isFinite(e[k]))row[k]=e[k];return row;}
function aggregate(staff,events){
 const rows=new Map(staff.map(s=>[s.id,{...s,newCustomers:0,repeatAdditions:0,unclassifiedAdditions:0,addCustomerCheckouts:0,transactions:0,billValue:0,netPayable:0,netRecorded:0,pointsIssued:0,lastActivity:null,reviewCount:0,customers:new Set(),orders:new Set(),newIds:new Set()}]));
 for(const e of events){if(!e.staffId)continue;let r=rows.get(e.staffId);if(!r){r={id:e.staffId,name:e.staffName||'Former / unavailable staff',merchantId:e.merchantId,merchantName:e.merchantName||'Unavailable shop',enabled:false,unavailable:true,newCustomers:0,repeatAdditions:0,unclassifiedAdditions:0,addCustomerCheckouts:0,transactions:0,billValue:0,netPayable:0,netRecorded:0,pointsIssued:0,lastActivity:null,reviewCount:0,customers:new Set(),orders:new Set(),newIds:new Set()};rows.set(e.staffId,r);}
  // A staff identity is scoped to its recorded shop; never attribute another shop's event.
  if(r.merchantId!==e.merchantId)continue;
  r.lastActivity=Math.max(r.lastActivity||0,Number(e.createdAt)||0)||null;
  if(e.action==='needs_review')r.reviewCount++;
  if(!['customer_added','confirmed','payment_received'].includes(e.action))continue;
  const key=e.merchantId+':'+(e.orderId||e.requestId||e.id);if(r.orders.has(key))continue;r.orders.add(key);r.transactions++;r.billValue+=Number(e.amount||0);r.pointsIssued+=Number(e.pointsToEarn||0);if(e.customerCode)r.customers.add(e.customerCode);
  if(Number.isFinite(e.payable)){r.netPayable+=e.payable;r.netRecorded++;}
  if(e.action==='customer_added'){r.addCustomerCheckouts++;if(e.onboardingClass==='new'){const customer=e.customerCode||key;if(!r.newIds.has(customer)){r.newIds.add(customer);r.newCustomers++;}}else if(e.onboardingClass==='existing')r.repeatAdditions++;else r.unclassifiedAdditions++;}
 }
 const result=[...rows.values()].map(({customers,orders,newIds,...r})=>({...r,customersServed:customers.size,billValue:Math.round(r.billValue*100)/100,netPayable:Math.round(r.netPayable*100)/100,pointsIssued:Math.round(r.pointsIssued*100)/100})).sort((a,b)=>b.transactions-a.transactions||a.name.localeCompare(b.name));
 const totals={staff:result.length,staffUsed:result.filter(s=>s.transactions>0).length,newCustomers:0,transactions:0,addCustomerCheckouts:0,unclassifiedAdditions:0,billValue:0,netPayable:0,netRecorded:0,reviewCount:0};for(const s of result)for(const k of Object.keys(totals))if(!['staff','staffUsed'].includes(k))totals[k]+=s[k]||0;for(const k of ['billValue','netPayable'])totals[k]=Math.round(totals[k]*100)/100;
 return {staff:result,totals};
}
async function directory(database,supabase){
 const db=await database();
 // Whitelist fields at the database boundary: credentials and push tokens never enter this report.
 const roster=await db.collection('ae_counter_staff').select('name','phone','merchantId','merchantName','enabled','mustChangePassword','createdAt').limit(1001).get();if(roster.docs.length>1000)fail('Too many staff accounts. Contact support to expand this report.',413);
 const allStaff=roster.docs.map(publicStaff),merchantIds=[...new Set(allStaff.map(s=>s.merchantId).filter(Boolean))];
 const names=new Map(allStaff.map(s=>[s.merchantId,s.merchantName]));
 for(let i=0;i<merchantIds.length;i+=100){const r=await supabase.from('merchants').select('id,name').in('id',merchantIds.slice(i,i+100));if(r.error)throw r.error;for(const m of r.data||[])names.set(m.id,m.name);}
 const staffOptions=allStaff.map(s=>({...s,merchantName:names.get(s.merchantId)||s.merchantName}));
 return {db,names,staffOptions,merchants:[...names].map(([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name))};
}
async function report(database,supabase,query={}){
 const merchantId=String(query.merchantId||''),staffId=String(query.staffId||''),page=Number(query.page??1),pageSize=50;
 if(merchantId&&!UUID.test(merchantId))fail('Choose a valid merchant.');if(staffId&&!/^[a-f0-9]{64}$/.test(staffId))fail('Choose a valid counter staff member.');if(!Number.isInteger(page)||page<1||page>10000)fail('Choose a valid page.');
 const range=historyRange(query),{db,names,staffOptions}=await directory(database,supabase);
 const selected=staffOptions.filter(s=>(!merchantId||s.merchantId===merchantId)&&(!staffId||s.id===staffId));
 const shops=merchantId?[merchantId]:[...new Set(selected.map(s=>s.merchantId))];
 if(shops.length>200)fail('Choose a merchant to load this report.',413);
 const events=[];let scanned=0;
 for(const shopId of shops){let after=null;while(true){let q=db.collection('ae_counter_activity').doc(shopId).collection('events').orderBy('createdAt','desc');if(range)q=q.where('createdAt','>=',range.start).where('createdAt','<',range.end);if(after)q=q.startAfter(after);const batch=await q.limit(500).get();scanned+=batch.docs.length;if(scanned>MAX_EVENTS)fail('Too much history. Choose a merchant or shorter dates.',413);for(const doc of batch.docs){const row=eventRow(doc,shopId);if(row.staffId&&(!staffId||row.staffId===staffId))events.push({...row,merchantName:names.get(shopId)||'Unavailable shop'});}if(batch.docs.length<500)break;after=batch.docs.at(-1);}}
 const summary=aggregate(selected,events),sorted=events.sort((a,b)=>b.createdAt-a.createdAt||a.id.localeCompare(b.id));
 const settings=shops.length?await db.getAll(...shops.map(id=>db.collection('ae_counter_settings').doc(id))):[];const modes=new Map(settings.map(doc=>[doc.id,doc.data()?.enabled===true]));
 return {...summary,staff:summary.staff.map(s=>({...s,counterMode:modes.get(s.merchantId)===true})),staffOptions:staffOptions.map(({id,name,merchantId,merchantName})=>({id,name,merchantId,merchantName})),merchants:[...names].map(([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name)),events:sorted.slice((page-1)*pageSize,page*pageSize),pagination:{page,pageSize,total:sorted.length,totalPages:Math.max(1,Math.ceil(sorted.length/pageSize))},timezone:'Asia/Kolkata',period:range?{from:new Date(range.start).toISOString(),toExclusive:new Date(range.end).toISOString()}:null,legacyOnboardingUnclassified:summary.totals.unclassifiedAdditions};
}
function registerAdminCounterReport(app,{database,supabase,auth,adminRole}){
 app.get('/api/admin/counter-staff/directory',auth,adminRole,async(req,res)=>{res.set('Cache-Control','no-store');try{const data=await directory(database,supabase);res.json({staffOptions:data.staffOptions.map(({id,name,merchantId,merchantName})=>({id,name,merchantId,merchantName})),merchants:data.merchants});}catch(error){res.status(error.status||503).json({error:error.status?error.message:'Counter staff directory unavailable. Please retry.'});}});
 app.get('/api/admin/counter-staff/report',auth,adminRole,async(req,res)=>{res.set('Cache-Control','no-store');try{res.json(await report(database,supabase,req.query));}catch(error){res.status(error.status||503).json({error:error.status?error.message:'Counter staff report unavailable. Please retry.'});}});
}
module.exports={aggregate,eventRow,publicStaff,report,directory,registerAdminCounterReport};
