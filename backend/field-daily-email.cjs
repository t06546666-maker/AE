const crypto=require('node:crypto');
const {visitReport}=require('./shop-prospects.cjs');
const {titanTransport}=require('./expense-email.cjs');
const RECIPIENT='sharon@affiliateinnovations.co.in';
const SENDER='info@affiliateinnovations.co.in';
const COLLECTION='ae_field_daily_visit_reports';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const indiaDate=value=>new Date(new Date(value).getTime()+19800000).toISOString().slice(0,10);
const yn=value=>value===true?'Yes':value===false?'No':'Not recorded';
const time=value=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'Not recorded';
const dateValid=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
function mailConfiguration(env=process.env,resend){
 const titan=env.EXPENSE_EMAIL_PROVIDER==='titan';
 return {configured:titan?env.TITAN_SMTP_USER===SENDER&&!!env.TITAN_SMTP_PASSWORD:!!resend&&(env.EXPENSE_FROM_EMAIL===SENDER||env.RESEND_FROM_EMAIL===SENDER),provider:titan?'titan':'resend',from:SENDER,to:RECIPIENT};
}
function createDailyVisitMailer({env=process.env,resend,mailer}={}){
 const send=async(message,key)=>{
  const config=mailConfiguration(env,resend);
  if(!config.configured)throw Object.assign(Error('The AE report email sender is not configured.'),{deliveryUnknown:false});
  if(config.provider==='titan'){
   const transport=titanTransport(env,mailer);let sending=false;
   try{await transport.verify();sending=true;const result=await transport.sendMail({...message,from:`AE Field Reports <${SENDER}>`,to:[RECIPIENT],messageId:`<${key}@affiliateinnovations.co.in>`});if(!result.accepted?.length||result.rejected?.length)throw Object.assign(Error('The email recipient was not accepted.'),{deliveryUnknown:false});return{id:result.messageId||key};}
   catch(error){if(error.deliveryUnknown===undefined)error.deliveryUnknown=sending;throw error;}finally{transport.close();}
  }
  try{
   const result=await resend.emails.send({from:`AE Field Reports <${SENDER}>`,to:[RECIPIENT],subject:message.subject,text:message.text,html:message.html,attachments:message.attachments.map(item=>({filename:item.filename,content:item.content.toString('base64')}))},{idempotencyKey:key});
   if(result.error)throw Object.assign(Error('The email provider rejected the report.'),{deliveryUnknown:Number(result.error.statusCode||500)>=500});
   return result.data;
  }catch(error){if(error.deliveryUnknown===undefined)error.deliveryUnknown=true;throw error;}
 };
 send.configuration=()=>mailConfiguration(env,resend);return send;
}
async function allCheckIns(db,managerId,date){
 const start='1970-01-01T00:00:00.000Z',end=new Date(Date.parse(date+'T00:00:00+05:30')+86400000).toISOString();const rows=[];
 for(let offset=0;;offset+=500){const result=await db.from('field_manager_visits').select('id,merchant_id,status,check_in_at,check_out_at,notes,reason,outcome,follow_up_date,problems,feedback,merchants(name,merchant_code,phone,address,route_name,merchant_categories(name))').eq('manager_id',managerId).gte('check_in_at',start).lt('check_in_at',end).order('check_in_at',{ascending:true}).order('id',{ascending:true}).range(offset,offset+499);if(result.error)throw Error('Registered merchant visits could not load.');rows.push(...(result.data||[]));if((result.data||[]).length<500)return rows;}
}
function classifyVisits(rows,checkIns=false){
 const clean=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
 const key=row=>checkIns?(row.merchant_id?'merchant:'+row.merchant_id:''):(row.merchant_id?'merchant:'+row.merchant_id:clean(row.name)&&clean(row.address)?'shop:'+clean(row.name)+'|'+clean(row.address):'');
 const at=row=>checkIns?row.check_in_at:(row.visit_date||indiaDate(row.created_at))+'T'+(row.created_at?new Date(row.created_at).toISOString().slice(11):'00:00:00.000Z');
 const seen=new Set();return [...rows].sort((a,b)=>at(a).localeCompare(at(b))||String(a.id).localeCompare(String(b.id))).map(row=>{const identity=key(row),previous=identity&&seen.has(identity);if(identity)seen.add(identity);const recorded=['first','repeat'].includes(row.visit_type)?row.visit_type:null;return{...row,visit_type:previous?'repeat':recorded|| (identity?'first':''),visit_type_source:previous?'Earlier saved visit':recorded?'Recorded by staff':identity?'First recorded visit':'Insufficient shop identity'};});
}
async function readDay({db,database,managerId,date,managerName}){
 if(!dateValid(date))throw Error('Select a valid report date.');
 const store=await database();
 const [prospects,checkIns,profile]=await Promise.all([store.collection('ae_shop_visit_tracking').where('manager_id','==',managerId).get(),allCheckIns(db,managerId,date),db.from('profiles').select('id,full_name,role').eq('id',managerId).maybeSingle()]);
 if(profile.error||!profile.data||profile.data.role!=='field_manager')throw Error('The field manager profile is unavailable.');
 const shop=visitReport(classifyVisits(prospects.docs.map(doc=>({id:doc.id,...doc.data()}))),{from:date,to:date});
 const todayChecks=classifyVisits(checkIns,true).filter(row=>indiaDate(row.check_in_at)===date),all=[...shop.rows,...todayChecks];
 return {date,managerId,managerName:profile.data.full_name||managerName||'Field Manager',shops:shop.rows,checkIns:todayChecks,summary:{...shop.summary,first:all.filter(row=>row.visit_type==='first').length,repeat:all.filter(row=>row.visit_type==='repeat').length,unclassified:all.filter(row=>!['first','repeat'].includes(row.visit_type)).length,checkIns:todayChecks.length}};
}
function snapshotHash(report){
 // Stable across repeat logouts. Do not include the email generation/logout time.
 const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
 return crypto.createHash('sha256').update(JSON.stringify(canonical(report))).digest('hex');
}
function activityBreakdown(report){
 return {first:report.shops.filter(row=>row.visit_type==='first').length,repeat:report.shops.filter(row=>row.visit_type==='repeat').length,unclassified:report.shops.filter(row=>!['first','repeat'].includes(row.visit_type)).length,onboarded:report.checkIns.length,total:report.shops.length+report.checkIns.length};
}
async function workbook(report){
 const ExcelJS=require('exceljs'),book=new ExcelJS.Workbook();book.creator='Affiliate Innovations Private Limited';
 const digitalColumns=['Digital Products Query','Digital Products Sold'];
 function sheet(name,headers,rows){const ws=book.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});ws.addRow(headers);rows.forEach(row=>ws.addRow(row));ws.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};ws.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF3358F4'}};ws.columns=headers.map(title=>({width:/Comment|Notes|Address|Problems|Feedback/.test(title)?40:22}));ws.eachRow(row=>{row.alignment={vertical:'top',wrapText:true};});ws.autoFilter={from:{row:1,column:1},to:{row:Math.max(1,rows.length+1),column:headers.length}};return ws;}
 const counts=activityBreakdown(report);
 sheet('Daily Summary',['Report date (IST)','Field Manager','First visits','Other shop revisits','Onboarded shop revisits','Visit type not recorded','Total recorded activities','Shop visit records','Onboarded','Interested','Follow-ups','Offers collected'],[[report.date,report.managerName,counts.first,counts.repeat,counts.onboarded,counts.unclassified,counts.total,report.shops.length,report.summary.onboarded,report.summary.interested,report.summary.follow_up,report.summary.offers_collected]]);
 sheet('Shop Visits',['Visit Date','Week','Main Location','Route','From','To','Sub Area / Street','Shop Name','Category','Contact Number','First / Repeat Visit','Onboarded','Interested','Requires Follow-up','Follow-up Date','Offers Collected','Comments','Additional Comments','Status','Recorded At (IST)','Updated At (IST)'],report.shops.map(row=>[row.visit_date,'Week '+Math.ceil(Number(row.visit_date.slice(8))/7),row.main_location,row.route_name,row.route_from,row.route_to,row.sub_route,row.name,row.category,row.contact_number,row.visit_type==='first'?'First time':row.visit_type==='repeat'?'Revisit':'Not recorded',yn(row.onboarded),yn(row.interested),yn(row.required_follow_up),row.follow_up_date,yn(row.offers_collected),row.notes,row.additional_comments,row.status,time(row.created_at),time(row.updated_at)]));
 sheet('Onboarded Shop Revisits',['Visit Date (IST)','Shop Name','Merchant Code','Category','Contact Number','Address','Route','Check-in (IST)','Check-out (IST)','Status','Reason','Outcome','Follow-up Date','Notes','Problems','Feedback'],report.checkIns.map(row=>[indiaDate(row.check_in_at),row.merchants?.name||'Not recorded',row.merchants?.merchant_code||'',row.merchants?.merchant_categories?.name||'',row.merchants?.phone||'',row.merchants?.address||'',row.merchants?.route_name||'',time(row.check_in_at),time(row.check_out_at),row.status,row.reason,row.outcome,row.follow_up_date,row.notes,row.problems,typeof row.feedback==='object'?JSON.stringify(row.feedback):row.feedback]));
 for(const name of ['Daily Summary','Shop Visits','Onboarded Shop Revisits']){
  const ws=book.getWorksheet(name),start=ws.columnCount+1;
  digitalColumns.forEach((title,index)=>{const col=start+index;ws.getColumn(col).width=28;const header=ws.getCell(1,col);header.value=title;header.font={bold:true,color:{argb:'FFFFFFFF'}};header.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF3358F4'}};header.alignment={wrapText:true};for(let row=2;row<=ws.rowCount;row++)ws.getCell(row,col).border={top:{style:'thin',color:{argb:'FFDCE3EF'}},bottom:{style:'thin',color:{argb:'FFDCE3EF'}},left:{style:'thin',color:{argb:'FFDCE3EF'}},right:{style:'thin',color:{argb:'FFDCE3EF'}}};});
  ws.autoFilter={from:{row:1,column:1},to:{row:Math.max(1,ws.rowCount),column:ws.columnCount}};
 }
 const checkSheet=book.getWorksheet('Onboarded Shop Revisits');const classificationColumn=checkSheet.columnCount+1;['First / Repeat Visit','Classification basis'].forEach((title,index)=>{checkSheet.getCell(1,classificationColumn+index).value=title;checkSheet.getColumn(classificationColumn+index).width=28;});report.checkIns.forEach((row,index)=>{checkSheet.getCell(index+2,classificationColumn).value=row.visit_type==='repeat'?'Revisit':row.visit_type==='first'?'First recorded visit':'Not recorded';checkSheet.getCell(index+2,classificationColumn+1).value=row.visit_type_source;});
 const notes=book.addWorksheet('Report Notes');notes.getColumn(1).width=110;[
  'This report contains saved visits for the stated India date, as of the logout/report request.',
  'Revisits are detected from earlier saved visits by this field manager: registered check-ins match merchant ID; shop tracking matches shop name and address. Same-day later visits count too. First means first recorded visit, not proof the shop was never visited. Source totals can overlap.',
  'Onboarded shop revisits are recorded check-ins at already onboarded merchants. First visits and Other shop revisits count only Shop Visits rows. Total recorded activities includes both sheets and is not a unique-shop total.',
  'Onboarded is a visit answer, not proof that a merchant account was created. Interest, onboarding and follow-up counts may overlap.',
  'Open check-ins are included and do not imply a completed visit. The report does not confirm attendance or prove a travelled route.',
  'Every recorded onboarded-shop check-in in the report day is included in Onboarded Shop Revisits, including multiple check-ins at the same shop. Digital Products Query and Digital Products Sold are blank fields for manual entry, not zero totals.',
  'No reward points or payment amounts are included. Contact details are for authorised business use only.',
  'If a manager signs out again after adding or changing data, an updated daily report can be sent. An unchanged logout is deduplicated.'
 ].forEach(text=>{notes.addRow([text]).alignment={wrapText:true,vertical:'top'};});
 return Buffer.from(await book.xlsx.writeBuffer());
}
async function reportMessage(report,updated){
 const s=report.summary,title=updated?'Updated daily field visit report':'Daily field visit report';
 const c=activityBreakdown(report);
 const summary=`First visits: ${c.first}\nOther shop revisits: ${c.repeat}\nOnboarded shop revisits: ${c.onboarded}\nVisit type not recorded: ${c.unclassified}\nTotal recorded activities: ${c.total}\n\nShop visit records: ${report.shops.length}\nOnboarded: ${s.onboarded}\nInterested: ${s.interested}\nFollow-ups: ${s.follow_up}\nOffers collected: ${s.offers_collected}`;
 const note='The Excel attachment includes shop visits and registered-merchant check-ins. First visits and Other shop revisits cover Shop Visits only; Onboarded shop revisits cover registered merchant check-ins separately. Total recorded activities adds both sources and is not a unique-shop total. Revisits use earlier saved records for this field manager. First means first recorded visit. No points are included.';
 const workbookBytes=await workbook(report);
 return {subject:`AE ${updated?'Updated ':''}Daily Visit Report — ${report.managerName.replace(/[\r\n]/g,' ')} — ${report.date}`,text:`${title}\n\nField Manager: ${report.managerName}\nReport date: ${report.date} (India time)\n\n${summary}\n\n${note}\n\nAE Field Reports`,html:`<div style="font-family:Arial,sans-serif;color:#17243d;max-width:700px;margin:auto"><img src="https://www.affiliateae.co.in/logo.png" alt="AE" width="90"><h1 style="font-size:24px">${title}</h1><p><strong>${escape(report.managerName)}</strong> · ${escape(report.date)} · India time</p><pre style="white-space:pre-wrap;font-family:Arial;line-height:1.9;background:#f2f5ff;padding:20px;border-radius:12px">${escape(summary)}</pre><p>${note}</p><h2 style="font-size:18px">Shop visits</h2>${report.shops.length?`<table style="width:100%;border-collapse:collapse"><tr><th align="left">Shop</th><th align="left">Visit</th><th align="left">Route</th></tr>${report.shops.slice(0,20).map(row=>`<tr><td style="padding:9px;border-bottom:1px solid #ddd">${escape(row.name)}</td><td style="padding:9px;border-bottom:1px solid #ddd">${row.visit_type==='first'?'First time':row.visit_type==='repeat'?'Revisit':'Not recorded'}</td><td style="padding:9px;border-bottom:1px solid #ddd">${escape(row.route_name||row.sub_route||'Not recorded')}</td></tr>`).join('')}</table>`:'<p>No Shop Visit Tracking records were saved for this date.</p>'}${report.shops.length>20?'<p>All remaining records are included in the Excel attachment.</p>':''}<p style="font-size:12px;color:#64748b">This is an automated report of recorded data, not a payment or attendance confirmation.</p></div>`,attachments:[{filename:`AE-Field-Visits-${report.date}.xlsx`,content:workbookBytes,contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}]};
}
function createFieldDailyReports({db,database,send,clock=()=>new Date()}){
 async function refFor(managerId,date){if(!/^[a-zA-Z0-9-]{1,120}$/.test(managerId)||!dateValid(date))throw Error('Invalid report identity.');return(await database()).collection(COLLECTION).doc(`${managerId}_${date}`);}
 async function enqueue({managerId,managerName,date=indiaDate(clock())}){const ref=await refFor(managerId,date);await ref.set({managerId,managerName:managerName||'Field Manager',date,recipient:RECIPIENT,requestedAt:clock().toISOString(),pending:true,requestId:crypto.randomUUID()},{merge:true});return{managerId,date};}
 async function deliver(job,round=0){
  const ref=await refFor(job.managerId,job.date),store=await database();let attempt,accepted=false;
  try{
   const at=clock().getTime();
   const claim=await store.runTransaction(async tx=>{const snap=await tx.get(ref),old=snap.data()||{};
    if(old.status==='delivery_unknown'){tx.set(ref,{pending:false},{merge:true});return{status:'delivery_unknown'};}
    if(['preparing','sending'].includes(old.status)){if(Date.parse(old.leaseUntil||'')>at)return{status:'busy'};tx.set(ref,{status:'delivery_unknown',error:'A previous send did not finish recording its result. Check the recipient before retrying.',pending:false},{merge:true});return{status:'delivery_unknown'};}
    const attemptId=crypto.randomUUID();tx.set(ref,{status:'preparing',attemptId,leaseUntil:new Date(at+120000).toISOString(),error:null,pending:false},{merge:true});return{status:'claimed',attemptId,requestId:old.requestId,lastSentHash:old.lastSentHash||null};});
   if(claim.status!=='claimed')return{status:claim.status};attempt=claim.attemptId;
   const report=await readDay({db,database,...job}),hash=snapshotHash(report);
   async function finish(values){return store.runTransaction(async tx=>{const snap=await tx.get(ref),current=snap.data()||{};if(current.attemptId!==attempt)throw Error('Report processing ownership changed.');const pending=current.requestId!==claim.requestId;tx.set(ref,{...values,pending,leaseUntil:null},{merge:true});return pending;});}
   if(claim.lastSentHash===hash){const pending=await finish({status:'accepted',checkedAt:clock().toISOString()});if(pending&&round<2)return deliver(job,round+1);return{status:'unchanged'};}
   const message=await reportMessage(report,!!claim.lastSentHash),key=`field-visits-${crypto.createHash('sha256').update(job.managerId+job.date+hash).digest('hex')}`;
   await ref.set({status:'sending',hash},{merge:true});
   const receipt=await send(message,key);accepted=true;
   const pending=await finish({status:'accepted',lastSentHash:hash,sentAt:clock().toISOString(),providerId:receipt?.id||null,summary:report.summary,error:null});if(pending&&round<2)return deliver(job,round+1);return{status:'accepted',recipient:RECIPIENT};
  }catch(error){
   const unknown=accepted||error.deliveryUnknown===true;
   if(attempt)await ref.set({status:unknown?'delivery_unknown':'failed',error:unknown?'Delivery result is uncertain. Check the recipient before retrying.':'Report preparation or email delivery failed. Retry after checking the sender configuration.',leaseUntil:null,pending:false},{merge:true}).catch(()=>{});
   return{status:unknown?'delivery_unknown':'failed'};
  }
 }
 async function status(managerId){const store=await database(),snapshot=await store.collection(COLLECTION).where('managerId','==',managerId).get();return{configuration:send.configuration?.()||{configured:false,from:SENDER,to:RECIPIENT},reports:snapshot.docs.map(doc=>{const row=doc.data();return{date:row.date,status:row.status||'queued',pending:row.pending===true,requestedAt:row.requestedAt,sentAt:row.sentAt||null,error:row.error||null,summary:row.summary||null};}).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,14)};}
 return{enqueue,deliver,status};
}
function registerFieldDailyReports(app,{auth,adminRole,service,background}){
 app.get('/api/admin/field-managers/:id/daily-email',auth,adminRole,async(req,res)=>{res.set('Cache-Control','no-store');try{res.json(await service.status(req.params.id));}catch{res.status(503).json({error:'Daily email report status is unavailable.'});}});
 app.post('/api/admin/field-managers/:id/daily-email',auth,adminRole,async(req,res)=>{res.set('Cache-Control','no-store');try{const date=String(req.body?.date||indiaDate(new Date()));if(!dateValid(date))return res.status(400).json({error:'Select a valid report date.'});const job=await service.enqueue({managerId:req.params.id,date});background(()=>service.deliver(job));res.status(202).json({status:'queued',recipient:RECIPIENT,date});}catch{res.status(503).json({error:'The daily report could not be queued.'});}});
}
module.exports={RECIPIENT,SENDER,COLLECTION,createDailyVisitMailer,mailConfiguration,readDay,snapshotHash,workbook,reportMessage,createFieldDailyReports,registerFieldDailyReports,indiaDate,classifyVisits};
