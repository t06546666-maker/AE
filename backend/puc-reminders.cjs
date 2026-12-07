const templateName='ae_puc_partner_expiry_reminder_v1';
const crypto=require('node:crypto');
function parameters(record,shop){
 const phone=String(record.phone||'').replace(/\D/g,'');
 if(!/^(?:91)?[6-9]\d{9}$/.test(phone))throw Error('A valid Indian customer phone is required.');
 if(record.status!=='completed'||record.consent!==true)throw Error('Customer service-reminder consent is required.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(record.expiryDate||''))throw Error('A valid certificate expiry is required.');
 const values=[record.name,record.model,record.plate,record.expiryDate.split('-').reverse().join('-'),shop.name,shop.address];
 if(values.some(v=>!String(v||'').trim()))throw Error('Complete customer, vehicle and shop location details first.');
 return {recipient:phone.length===10?'91'+phone:phone,values:values.map(v=>String(v).trim().replace(/[\r\n\t]+/g,' '))};
}

const indiaDay=value=>new Date(new Date(value).getTime()+19800000).toISOString().slice(0,10);
function expiryMessage(record,shop,now=new Date()){
 const expiry=String(record.expiryDate||'');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(expiry)||!Number.isFinite(Date.parse(expiry))||new Date(expiry).toISOString().slice(0,10)!==expiry)throw Error('Invalid certificate expiry.');
 const days=Math.round((Date.parse(expiry)-Date.parse(indiaDay(now)))/86400000);
 const title=days>0?`PUC കാലാവധി ഇനി ${days} ദിവസം`:days===0?'PUC കാലാവധി ഇന്ന് അവസാനിക്കും':'PUC കാലാവധി അവസാനിച്ചു';
 const remaining=days>0?`${days} ദിവസത്തിനകം കാലാവധി അവസാനിക്കും`:days===0?'കാലാവധി ഇന്ന് അവസാനിക്കും':`${Math.abs(days)} ദിവസം മുമ്പ് കാലാവധി അവസാനിച്ചു`;
 return {days,title,body:`ഹായ് ${record.name}, നിങ്ങളുടെ ${record.model} വാഹനത്തിന്റെ (${record.plate}) പുക പരിശോധനാ സർട്ടിഫിക്കറ്റിന്റെ ${remaining}. അവസാന തീയതി: ${expiry.split('-').reverse().join('-')}. പുതുക്കാൻ ${shop.address}-ലെ ${shop.name} സന്ദർശിക്കുക.`};
}
async function pushReminder(db,pushCustomer,record,shop,now){
 if(!pushCustomer)return false;
 const national=String(record.phone).replace(/\D/g,'').slice(-10);
 const result=await db.from('customers').select('id').in('phone',[national,'91'+national,'+91'+national]).maybeSingle();
 if(result.error||!result.data?.id)return false;
 const copy=expiryMessage(record,shop,now);
 return Boolean(await pushCustomer(result.data.id,copy.title,copy.body,{url:'/customer/home',type:'puc_reminder',plate:record.plate,expiryDate:record.expiryDate,daysRemaining:String(copy.days)}));
}
async function claimDaily(store,shop,ref,record,channel,now){
 const day=indiaDay(now),key=crypto.createHash('sha256').update([shop.id,String(record.phone).replace(/\D/g,'').slice(-10),String(record.plate).replace(/\s+/g,'').toUpperCase(),record.expiryDate,day,channel].join(':')).digest('hex');
 const audit=store.collection('ae_puc_shops').doc(shop.id).collection('daily_reminders').doc(key);
 const legacy=ref.collection('reminders').doc(record.expiryDate);
 const claimed=await store.runTransaction(async tx=>{
  const current=await tx.get(audit);
  if(current.exists&&['sending','accepted','needs_review'].includes(current.data().status))return false;
  if(channel==='whatsapp'){
   const old=await tx.get(legacy);
   if(old.exists){const data=old.data(),stamp=data.updatedAt||data.createdAt;if(stamp&&indiaDay(stamp)===day&&['sending','accepted','needs_review'].includes(data.status))return false;}
  }
  tx.set(audit,{status:'sending',day,channel,plate:record.plate,expiryDate:record.expiryDate,createdAt:new Date(now).getTime(),updatedAt:new Date(now).getTime()});return true;
 });
 return {audit,claimed};
}
function registerPucReminders(app,{db,database,auth,merchantRole,send,resolveTemplate,pushCustomer,now=()=>new Date()}){
 async function context(req){
  const result=await db.from('active_merchants').select('id,name,address,merchant_categories(name)').eq('id',req.auth.profile.merchant_id).maybeSingle();
  const shop=result.data;
  if(result.error||!shop||!require('./puc-register.cjs').eligibleCategory(shop.merchant_categories?.name))throw Object.assign(Error('PUC category access required.'),{status:403});
  const channel=String(req.body?.channel||req.query?.channel||'whatsapp').toLowerCase();
  if(!['whatsapp','push','all'].includes(channel))throw Object.assign(Error('Choose WhatsApp, App Push or both.'),{status:400});
  let template=null;if(channel!=='push'){template=await resolveTemplate(shop);if(!template)throw Object.assign(Error('The category renewal template is awaiting Meta approval. No message was sent.'),{status:503});}
  const store=await database();return {shop,channel,template,store};
 }
 async function deliver(ctx,id){
  const {shop,channel,template,store}=ctx;
  const ref=store.collection('ae_puc_shops').doc(shop.id).collection('registrations').doc(id),doc=await ref.get();
  if(!doc.exists||doc.data()?.testAccount===true)throw Object.assign(Error('Vehicle record not found.'),{status:404});
  const record=doc.data();let value;try{value=parameters(record,shop);expiryMessage(record,shop,now());}catch(e){throw Object.assign(e,{status:400});}
  const result={whatsappAccepted:0,pushAccepted:0,skipped:0,failed:0};
  for(const route of (channel==='all'?['whatsapp','push']:[channel])){
   const time=now(),claim=await claimDaily(store,shop,ref,record,route,time);
   if(!claim.claimed){result.skipped++;continue;}
   try{
    let accepted,messageId=null;
    if(route==='whatsapp'){const sent=await send({merchantId:shop.id,recipient:value.recipient,templateName:template.name,languageCode:template.language,messageType:'puc_reminder',components:[{type:'body',parameters:value.values.map(text=>({type:'text',text}))}]});accepted=Boolean(sent.sent);messageId=sent.messageId||null;}
    else accepted=await pushReminder(db,pushCustomer,record,shop,time);
    await claim.audit.update({status:accepted?'accepted':route==='whatsapp'?'needs_review':'not_sent',messageId,updatedAt:new Date(now()).getTime()});
    if(accepted)result[route==='whatsapp'?'whatsappAccepted':'pushAccepted']++;else result.failed++;
   }catch{await claim.audit.update({status:'needs_review',updatedAt:new Date(now()).getTime()});result.failed++;}
  }
  return result;
 }
 app.post('/api/merchant/puc/records/:id/reminder',auth,merchantRole,async(req,res)=>{
  try{
   if(!/^[a-f0-9]{64}$/.test(req.params.id))return res.status(400).json({error:'Invalid vehicle record.'});
   const ctx=await context(req),result=await deliver(ctx,req.params.id);
   if(result.skipped&&!result.whatsappAccepted&&!result.pushAccepted&&!result.failed)return res.status(409).json({code:'PUC_REMINDER_ALREADY_SENT_TODAY',error:'Reminder already submitted today. You can send it again tomorrow.',...result});
   if(result.failed&&!result.whatsappAccepted&&!result.pushAccepted)return res.status(503).json({error:'Reminder was not confirmed. Check message history or customer app notification access before retrying.',...result});
   return res.json({success:true,status:'accepted',channel:ctx.channel,pushed:result.pushAccepted>0,...result,message:`WhatsApp accepted: ${result.whatsappAccepted}. App push accepted: ${result.pushAccepted}. Already submitted today: ${result.skipped}.`});
  }catch(e){return res.status(e.status||503).json({error:e.status?e.message:'Reminder could not be confirmed. Check message history before retrying.'});}
 });
 app.post('/api/merchant/puc/records/batch-reminders',auth,merchantRole,async(req,res)=>{
  try{
   const ids=[...new Set(Array.isArray(req.body?.ids)?req.body.ids.slice(0,100):[])];
   if(!ids.length||ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)))return res.status(400).json({error:'Choose valid vehicle records.'});
   const ctx=await context({...req,body:{...req.body,channel:req.body?.channel||'all'}}),totals={whatsappAccepted:0,pushAccepted:0,skipped:0,failed:0};
   for(const id of ids){try{const result=await deliver(ctx,id);for(const key of Object.keys(totals))totals[key]+=result[key];}catch{totals.failed++;}}
   return res.json({success:true,processed:ids.length,channel:ctx.channel,...totals,message:`WhatsApp accepted: ${totals.whatsappAccepted}. App push accepted: ${totals.pushAccepted}. Already submitted today: ${totals.skipped}. Not confirmed: ${totals.failed}.`});
  }catch(e){return res.status(e.status||503).json({error:e.status?e.message:'Failed to process batch reminders.'});}
 });
}
module.exports={parameters,registerPucReminders,templateName,indiaDay,expiryMessage,claimDaily};
