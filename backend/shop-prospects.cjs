const STATUSES=['visited','interested','follow_up','not_interested','onboarded'];
const FLAGS=['onboarded','interested','required_follow_up','offers_collected'];
function validDate(value){return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;}
function indiaDate(value){const date=new Date(value);return Number.isFinite(date.getTime())?new Date(date.getTime()+19800000).toISOString().slice(0,10):'';}
function reportVisit(row){
 const flag=(key,fallback)=>typeof row[key]==='boolean'||row[key]===null?row[key]:fallback;
 return {...row,visit_date:validDate(row.visit_date||'')?row.visit_date:indiaDate(row.created_at),main_location:row.main_location||'',route_name:row.route_name||'',route_from:row.route_from||'',route_to:row.route_to||'',sub_route:row.sub_route||'',contact_number:row.contact_number||'',visit_type:row.visit_type||'',additional_comments:row.additional_comments||'',onboarded:flag('onboarded',row.status==='onboarded'?true:null),interested:flag('interested',row.status==='interested'?true:row.status==='not_interested'?false:null),required_follow_up:flag('required_follow_up',row.status==='follow_up'||row.follow_up_date?true:null),offers_collected:flag('offers_collected',null)};
}
function resolveVisitRoute(data,catalog,old){
 if(data.route_name===undefined){if(old?.route_name&&data.main_location!==undefined&&data.main_location!==old.main_location)throw Error('Select the route again when changing its main location.');return data;}
 if(!data.route_name)return {...data,route_from:'',route_to:''};
 if(old?.route_name===data.route_name){if(data.main_location&&data.main_location!==old.main_location)throw Error('The selected route belongs to a different main location.');return {...data,main_location:old.main_location||'',route_from:old.route_from||'',route_to:old.route_to||''};}
 const route=catalog.routes.find(r=>r.name===data.route_name&&r.active!==false);
 if(!route)throw Error('Choose an active route from the saved route plans.');
 if(data.main_location&&data.main_location!==route.location)throw Error('The selected route belongs to a different main location.');
 return {...data,main_location:route.location,route_from:route.from||'',route_to:route.to||''};
}
function visitReport(rows,filters){
 const from=String(filters.from||''),to=String(filters.to||'');
 if((from&&!validDate(from))||(to&&!validDate(to))||(from&&to&&from>to))throw Error('Select a valid date range.');
 const terms=String(filters.search||'').trim().normalize('NFKC').toLocaleLowerCase().slice(0,160).split(/\s+/).filter(Boolean);
 const result=rows.map(reportVisit).filter(row=>{
  const value=[row.name,row.address,row.category,row.contact_number,row.main_location,row.route_name,row.route_from,row.route_to,row.sub_route].filter(Boolean).join(' ').normalize('NFKC').toLocaleLowerCase();
  return terms.every(term=>value.includes(term))&&(!filters.status||row.status===filters.status)&&(!(from||to)||!!row.visit_date)&&(!from||row.visit_date>=from)&&(!to||row.visit_date<=to)&&(!filters.mainLocation||row.main_location===filters.mainLocation)&&(!filters.routeName||(filters.routeName==='__unassigned'? !row.route_name:row.route_name===filters.routeName))&&(!filters.subRoute||row.sub_route===filters.subRoute)&&(!filters.outcome||(FLAGS.includes(filters.outcome)?row[filters.outcome]===true:row.visit_type===filters.outcome));
 }).sort((a,b)=>b.visit_date.localeCompare(a.visit_date)||String(b.created_at).localeCompare(String(a.created_at))||a.id.localeCompare(b.id));
 const daily=new Map(),routes=new Map();
 const summary={visits:result.length,revisits:result.filter(row=>row.visit_type==='repeat').length,onboarded:0,interested:0,follow_up:0,offers_collected:0};
 for(const row of result){const day=daily.get(row.visit_date)||{date:row.visit_date,visits:0,revisits:0,onboarded:0,interested:0,follow_up:0,offers_collected:0};const routeKey=JSON.stringify([row.route_name,row.main_location,row.route_from,row.route_to]);const route=routes.get(routeKey)||{route_name:row.route_name,main_location:row.main_location,route_from:row.route_from,route_to:row.route_to,visits:0,revisits:0,onboarded:0,interested:0,follow_up:0,offers_collected:0};day.visits++;route.visits++;if(row.visit_type==='repeat'){day.revisits++;route.revisits++;}for(const [field,key] of [['onboarded','onboarded'],['interested','interested'],['required_follow_up','follow_up'],['offers_collected','offers_collected']])if(row[field]===true){day[key]++;route[key]++;summary[key]++;}daily.set(row.visit_date,day);routes.set(routeKey,route);}
 return {rows:result,summary,dailyCounts:[...daily.values()].sort((a,b)=>b.date.localeCompare(a.date)),routeCounts:[...routes.values()].sort((a,b)=>a.main_location.localeCompare(b.main_location)||a.route_name.localeCompare(b.route_name,undefined,{numeric:true}))};
}
function reportCsv(rows){
 const cell=value=>'"'+String(value??'').replace(/^(?:\s*[=+@-]|[\t\r\n])/,"'$&").replace(/"/g,'""')+'"';
 const yn=value=>value===true?'Yes':value===false?'No':'Not recorded';
 const headers=['Month/Date','Week','Main Location','Route','Route From','Route To','Sub Area / Street','Merchant Name','Category of Merchant','Visits','Onboarded Y/N','Interested Y/N','Required Follow up','Comments','Offers Collected for Onboarded Merchant','Contact Number','Additional Comments','Field Manager','Follow-up Date','Status'];
 return '\uFEFF'+[headers,...rows.map(row=>[row.visit_date,row.visit_date?'Week '+Math.ceil(Number(row.visit_date.slice(8))/7):'',row.main_location,row.route_name,row.route_from,row.route_to,row.sub_route,row.name,row.category,row.visit_type==='first'?'First time':row.visit_type==='repeat'?'Repeat visit':'Not recorded',yn(row.onboarded),yn(row.interested),yn(row.required_follow_up),row.notes,yn(row.offers_collected),row.contact_number,row.additional_comments,row.manager_name,row.follow_up_date,row.status])].map(row=>row.map(cell).join(',')).join('\r\n');
}
function validateProspect(body){
 const text=(key,max)=>String(body?.[key]??'').trim().slice(0,max);
 const data={name:text('name',160),category:text('category',100),address:text('address',500),status:text('status',30),notes:text('notes',2000),follow_up_date:text('follow_up_date',10)};
 if(!data.name||!data.address)throw Error('Enter the shop name and address.');
 if(!STATUSES.includes(data.status))throw Error('Select a valid visit status.');
 for(const [key,max] of [['main_location',120],['route_name',80],['sub_route',160],['contact_number',30],['additional_comments',2000],['visit_type',20],['visit_date',10]])if(Object.hasOwn(body,key))data[key]=text(key,max);
 if(data.visit_date&&!validDate(data.visit_date))throw Error('Select a valid visit date.');
 if(data.visit_type&&!['first','repeat'].includes(data.visit_type))throw Error('Select first time or repeat visit.');
 if(data.contact_number&&!/^\+?\d{10,15}$/.test(data.contact_number.replace(/[\s()-]/g,'')))throw Error('Enter a valid contact number (10–15 digits).');
 for(const key of FLAGS)if(Object.hasOwn(body,key)){if(body[key]!==null&&typeof body[key]!=='boolean')throw Error('Select Yes, No or Not recorded for the visit outcomes.');data[key]=body[key];}
 for(const [key,max] of [['latitude',90],['longitude',180]]){
  if(body?.[key]==null||String(body[key]).trim()===''||!Number.isFinite(Number(body[key]))||Math.abs(Number(body[key]))>max)throw Error('Set a valid shop location on the map.');
  data[key]=Number(body[key]);
 }
 if(data.follow_up_date&&(!/^\d{4}-\d{2}-\d{2}$/.test(data.follow_up_date)||new Date(data.follow_up_date+'T00:00:00Z').toISOString().slice(0,10)!==data.follow_up_date))throw Error('Select a valid follow-up date.');
 return data;
}
function registerShopProspects(app,{auth,database,routeCatalog=async()=>({routes:[]})}){
 const permitted=(req,res,next)=>['admin','field_manager'].includes(req.auth.profile.role)?next():res.status(403).json({error:'Field Manager or Admin access required.'});
 const owner=(req,row)=>req.auth.profile.role==='admin'||row.manager_id===req.auth.profile.id;
 const collection=async()=> (await database()).collection('ae_shop_visit_tracking');
 app.get('/api/shop-visit-tracking',auth,permitted,async(req,res)=>{
  try{
   let query=await collection();
   if(req.auth.profile.role==='field_manager')query=query.where('manager_id','==',req.auth.profile.id);
   else if(req.query.managerId)query=query.where('manager_id','==',String(req.query.managerId).slice(0,120));
   // Sort and filter after the single ownership query; no composite index is needed.
   const snap=await query.get();
   const rows=snap.docs.map(doc=>({id:doc.id,...doc.data()}));
   const managers=[...new Map(rows.map(row=>[row.manager_id,{id:row.manager_id,name:row.manager_name}])).values()];
   let report;try{report=visitReport(rows,req.query);}catch(error){return res.status(400).json({error:error.message});}
   if(req.query.export==='csv'){res.set('Content-Type','text/csv; charset=utf-8');res.set('Content-Disposition','attachment; filename="AE-shop-visits.csv"');res.set('Cache-Control','no-store');return res.send(reportCsv(report.rows));}
   return res.json({visits:report.rows.slice(0,500),total:report.rows.length,managers,dailyCounts:report.dailyCounts,routeCounts:report.routeCounts,summary:report.summary,recordedRoutes:[...new Set(rows.filter(r=>!req.query.mainLocation||r.main_location===req.query.mainLocation).map(r=>r.route_name).filter(Boolean))].sort(),locations:[...new Set(rows.map(r=>r.main_location).filter(Boolean))].sort(),subRoutes:[...new Set(rows.filter(r=>(!req.query.mainLocation||r.main_location===req.query.mainLocation)&&(!req.query.routeName||(req.query.routeName==='__unassigned'?!r.route_name:r.route_name===req.query.routeName))).map(r=>r.sub_route).filter(Boolean))].sort()});
  }catch{return res.status(503).json({error:'Shop visit tracking could not load. Please retry.'});}
 });
 app.get('/api/shop-visit-tracking/:id/history',auth,permitted,async(req,res)=>{
  try{const ref=(await collection()).doc(req.params.id),snap=await ref.get();if(!snap.exists)return res.status(404).json({error:'Shop visit not found.'});if(!owner(req,snap.data()))return res.status(403).json({error:'This visit belongs to another Field Manager.'});const history=await ref.collection('history').orderBy('at','desc').get();return res.json({events:history.docs.map(doc=>({id:doc.id,...doc.data()}))});}catch{return res.status(503).json({error:'Visit history could not load.'});}
 });
 app.post('/api/shop-visit-tracking',auth,permitted,async(req,res)=>{
  if(req.auth.profile.role!=='field_manager')return res.status(403).json({error:'Visits must be recorded from the Field Manager account.'});
  let data;try{data=validateProspect(req.body);}catch(error){return res.status(400).json({error:error.message});}
  try{
   const catalog=data.route_name?await routeCatalog():{routes:[]};try{data=resolveVisitRoute(data,catalog);}catch(error){return res.status(400).json({error:error.message});}
   const db=await database(),ref=db.collection('ae_shop_visit_tracking').doc(),at=new Date().toISOString();
   const row={...data,visit_date:data.visit_date||indiaDate(at),manager_id:req.auth.profile.id,manager_name:req.auth.profile.full_name||'Field Manager',created_at:at,updated_at:at};
   const batch=db.batch();batch.set(ref,row);batch.set(ref.collection('history').doc(),{...row,at,action:'created'});await batch.commit();return res.status(201).json({visit:{id:ref.id,...row}});
  }catch{return res.status(503).json({error:'Visit could not be saved. Please retry.'});}
 });
 app.post('/api/shop-visit-tracking/:id/revisits',auth,permitted,async(req,res)=>{
  if(req.auth.profile.role!=='field_manager')return res.status(403).json({error:'Only the recording Field Manager can record a revisit.'});
  const requestKey=String(req.body?.request_key||'');
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestKey))return res.status(400).json({error:'Start a new revisit before saving. This prevents duplicate visits.'});
  let data;try{data=validateProspect({...req.body,visit_type:'repeat'});}catch(error){return res.status(400).json({error:error.message});}
  if(data.visit_date&&data.visit_date>indiaDate(new Date()))return res.status(400).json({error:'An actual revisit cannot have a future visit date. Use Follow-up date for a planned return.'});
  try{
   const db=await database(),source=db.collection('ae_shop_visit_tracking').doc(req.params.id);
   const key=require('node:crypto').createHash('sha256').update(JSON.stringify([req.auth.profile.id,req.params.id,requestKey])).digest('hex');
   const ref=db.collection('ae_shop_visit_tracking').doc('revisit-'+key);
   const catalog=data.route_name?await routeCatalog():{routes:[]};
   const result=await db.runTransaction(async tx=>{
    const [snapshot,existing]=await Promise.all([tx.get(source),tx.get(ref)]);
    if(!snapshot.exists)return {status:404,error:'Shop visit not found.'};
    const old=snapshot.data();
    if(!owner(req,old))return {status:403,error:'This shop belongs to another Field Manager.'};
    if(existing.exists)return {visit:{id:ref.id,...existing.data()},duplicate:true};
    let routed;try{routed=resolveVisitRoute(data,catalog);}catch(error){return {status:400,error:error.message};}
    const at=new Date().toISOString(),shopId=old.shop_visit_id||source.id;
    const row={...routed,visit_date:data.visit_date||indiaDate(at),visit_type:'repeat',entry_kind:'revisit',shop_visit_id:shopId,previous_visit_id:source.id,manager_id:req.auth.profile.id,manager_name:req.auth.profile.full_name||'Field Manager',created_at:at,updated_at:at};
    const event={...row,visit_id:ref.id,at,action:'revisited'};
    tx.set(ref,row);tx.set(ref.collection('history').doc(),event);
    tx.set(db.collection('ae_shop_visit_tracking').doc(shopId).collection('history').doc(ref.id),event);
    return {visit:{id:ref.id,...row},duplicate:false};
   });
   return result.error?res.status(result.status).json({error:result.error}):res.status(result.duplicate?200:201).json(result);
  }catch{return res.status(503).json({error:'Revisit could not be saved. Retry this form without starting another revisit.'});}
 });
 app.put('/api/shop-visit-tracking/:id',auth,permitted,async(req,res)=>{
  if(req.auth.profile.role!=='field_manager')return res.status(403).json({error:'Only the recording Field Manager can update this visit.'});
  let data;try{data=validateProspect(req.body);}catch(error){return res.status(400).json({error:error.message});}
  try{
   const catalog=data.route_name?await routeCatalog():{routes:[]};
   const db=await database(),ref=db.collection('ae_shop_visit_tracking').doc(req.params.id);
   const result=await db.runTransaction(async tx=>{
    const snap=await tx.get(ref);if(!snap.exists)return {status:404,error:'Shop visit not found.'};const old=snap.data();
    if(!owner(req,old))return {status:403,error:'This visit belongs to another Field Manager.'};
    if(req.body.updated_at!==old.updated_at)return {status:409,error:'This visit changed. Refresh before editing again.'};
    let routed;try{routed=resolveVisitRoute(data,catalog,old);}catch(error){return {status:400,error:error.message};}
    const at=new Date().toISOString(),row={...old,...routed,updated_at:at};
    tx.set(ref,row);tx.set(ref.collection('history').doc(),{...row,at,action:'updated'});return {visit:{id:ref.id,...row}};
   });
   return result.error?res.status(result.status).json({error:result.error}):res.json(result);
  }catch{return res.status(503).json({error:'Visit could not be updated. Please retry.'});}
 });
}
module.exports={registerShopProspects,validateProspect,STATUSES,reportVisit,visitReport,reportCsv,resolveVisitRoute};
