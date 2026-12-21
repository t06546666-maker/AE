const assert=require('node:assert/strict');
const {registerShopProspects,visitReport}=require('../backend/shop-prospects.cjs');
const {readDay,reportMessage}=require('../backend/field-daily-email.cjs');
const ExcelJS=require('exceljs');
function fixture(){
 const rows=new Map();let next=0,tail=Promise.resolve();
 const snapshot=(key)=>({id:key.split('/').at(-1),exists:rows.has(key),data:()=>rows.get(key)});
 function reference(key){return {id:key.split('/').at(-1),get:async()=>snapshot(key),collection:name=>collection(key+'/'+name)};}
 function collection(key){const conditions=[];return {doc:id=>reference(key+'/'+(id||'event-'+(++next))),where(field,op,value){conditions.push([field,value]);return this;},orderBy(){return this;},async get(){return {docs:[...rows.keys()].filter(k=>k.startsWith(key+'/')&&!k.slice(key.length+1).includes('/')&&conditions.every(([field,value])=>rows.get(k)[field]===value)).map(snapshot)};}};}
 const db={rows,collection,runTransaction(fn){const run=tail.then(async()=>{const pending=[];const result=await fn({get:ref=>ref.get(),set:(ref,value)=>pending.push([ref,value])});for(const [ref,value] of pending)rows.set(ref.key,value);return result;});tail=run.catch(()=>{});return run;}};
 // Retain document paths in the test double, not in production records.
 function refWithKey(key){return {...reference(key),key,collection:name=>colWithKey(key+'/'+name)};}
 function colWithKey(key){return {...collection(key),doc:id=>refWithKey(key+'/'+(id||'event-'+(++next)))};}
 db.collection=colWithKey;
 const routes={};registerShopProspects({get:(p,...h)=>routes['GET '+p]=h.at(-1),post:(p,...h)=>routes['POST '+p]=h.at(-1),put:(p,...h)=>routes['PUT '+p]=h.at(-1)},{auth(){},database:async()=>db,routeCatalog:async()=>({routes:[{name:'Chittur 1',location:'Chittur',from:'Bus stand',to:'Market road',active:true}]})});
 const old={name:'Example shop',address:'Example address',category:'Grocery',contact_number:'9000000000',latitude:10.7,longitude:76.75,status:'visited',visit_date:'2026-12-15',visit_type:'first',route_name:'Chittur 1',main_location:'Chittur',route_from:'Bus stand',route_to:'Market road',sub_route:'Market',manager_id:'manager-one',manager_name:'Manager',created_at:'2026-12-15T04:00:00Z',updated_at:'2026-12-15T04:00:00Z'};
 rows.set('ae_shop_visit_tracking/original',old);
 async function call(route,body,role='field_manager',manager='manager-one',id='original'){
  const req={auth:{profile:{role,id:manager,full_name:'Manager'}},params:{id},query:{},body};const res={code:200,status(code){this.code=code;return this;},json(value){this.body=value;return this;},set(){return this;}};
  await routes[route](req,res);return res;
 }
 return {db,old,call};
}
async function main(){
 const f=fixture(),update='PUT /api/shop-visit-tracking/:id',revisit='POST /api/shop-visit-tracking/:id/revisits';
 let r=await f.call(update,{...f.old,notes:'Corrected spelling',updated_at:f.old.updated_at});assert.equal(r.code,200);
 let rootRows=()=>[...f.db.rows].filter(([k])=>k.split('/').length===2).map(([id,row])=>({id:id.split('/')[1],...row}));
 assert.equal(rootRows().length,1,'Ordinary edits must not create a visit');assert.equal(visitReport(rootRows(),{from:'2026-12-21',to:'2026-12-21'}).summary.visits,0);
 const body={...f.old,visit_date:'2026-12-21',request_key:'11111111-1111-4111-8111-111111111111',visit_type:'first',manager_id:'forged',notes:'Returned to the shop today'};
 r=await f.call(revisit,{...body,request_key:''});assert.equal(r.code,400);
 r=await f.call(revisit,body,'admin');assert.equal(r.code,403);
 r=await f.call(revisit,body,'field_manager','another-manager');assert.equal(r.code,403);
 r=await f.call(revisit,{...body,visit_date:'2099-01-01'});assert.equal(r.code,400);
 r=await f.call(revisit,{...body,route_name:'Unknown route'});assert.equal(r.code,400);assert.equal(rootRows().length,1);
 const originalBefore={...f.db.rows.get('ae_shop_visit_tracking/original')};
 const first=await f.call(revisit,body);assert.equal(first.code,201);assert.equal(first.body.visit.visit_type,'repeat');assert.equal(first.body.visit.manager_id,'manager-one');assert.equal(first.body.visit.visit_date,'2026-12-21');assert.equal(first.body.visit.shop_visit_id,'original');assert.deepEqual(f.db.rows.get('ae_shop_visit_tracking/original'),originalBefore,'Revisit must preserve original visit and date');
 const repeated=await f.call(revisit,body);assert.equal(repeated.code,200);assert.equal(repeated.body.visit.id,first.body.visit.id);assert.equal(rootRows().length,2,'Retry must not double count');
 const secondBody={...body,request_key:'22222222-2222-4222-8222-222222222222'};
 await Promise.all([f.call(revisit,secondBody),f.call(revisit,secondBody)]);assert.equal(rootRows().length,3,'Concurrent duplicate submission must count once');
 const today=visitReport(rootRows(),{from:'2026-12-21',to:'2026-12-21'});assert.equal(today.summary.visits,2);assert.equal(today.summary.revisits,2);assert.equal(today.dailyCounts[0].revisits,2);assert.equal(today.routeCounts[0].revisits,2);
 const oldDay=visitReport(rootRows(),{from:'2026-12-15',to:'2026-12-15'});assert.equal(oldDay.summary.visits,1);assert.equal(oldDay.summary.revisits,0);
 const edited=await f.call(update,{...first.body.visit,notes:'A correction',updated_at:first.body.visit.updated_at},'field_manager','manager-one',first.body.visit.id);assert.equal(edited.code,200);assert.equal(rootRows().length,3);
 const history=[...f.db.rows].filter(([k,v])=>k.startsWith('ae_shop_visit_tracking/original/history/')&&v.action==='revisited');assert.equal(history.length,2);assert(history.every(([,row])=>row.visit_date==='2026-12-21'));
 const sql={from(table){if(table==='profiles')return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:'manager-one',role:'field_manager',full_name:'Manager'}})};return{select(){return this;},eq(){return this;},gte(){return this;},lt(){return this;},order(){return this;},range:async()=>({data:[]})};}};
 const report=await readDay({db:sql,database:async()=>f.db,managerId:'manager-one',date:'2026-12-21'});assert.equal(report.shops.length,2);assert.equal(report.summary.repeat,2);
 const message=await reportMessage(report,false);assert(message.text.includes('Other shop revisits: 2'));const book=new ExcelJS.Workbook();await book.xlsx.load(message.attachments[0].content);assert.equal(book.getWorksheet('Shop Visits').rowCount,3);assert.equal(book.getWorksheet('Shop Visits').getCell('K2').value,'Revisit');
 console.log('PASS: edits add no visits, dated revisits preserve earlier records, ownership/admin validation, future-date rejection, retry/concurrent dedupe, summary/day/route counts, shop history and daily Excel report. No production data changed.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
