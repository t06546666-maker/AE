const crypto=require('node:crypto');
const campaign=require('./whatsapp-video-campaign.json');
const {phoneKey}=require('./customer-whatsapp-preferences.cjs');
const {historyByPhone}=require('./whatsapp-video-repository.cjs');
const DAY=86400000,CONFIG='ae_whatsapp_video_daily',ATTEMPTS='ae_whatsapp_video_attempts',BUDGET='ae_whatsapp_video_budget';
const BLOCKS=new Set([1,2,4,10,17,190,200,368,80007,130429,131005,131031,131042,131048,131049,131056,131064,131063,132001,132015,132016]);
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const callbackId=item=>/^ae_video:([0-9a-f-]{36})$/i.exec(item?.biz_opaque_callback_data||'')?.[1]||null;
function strictConsent(customer,preference){return preference?.eligible===true&&(preference.source==='explicit_preference'||Number.isFinite(Date.parse(customer?.whatsapp_opt_in_at||'')));}
function createVideoDaily({database,repo,preferences,meta,recordOutgoing=async()=>{},now=()=>Date.now(),uuid=()=>crypto.randomUUID()}){
  const configRef=db=>db.collection(CONFIG).doc(campaign.campaignId);
  const recipients=db=>configRef(db).collection('recipients');
  async function pause(reason,code='AE_QUEUE_CHECK') {const db=await database();await configRef(db).set({status:'paused',pause:{code:String(code),reason:String(reason).slice(0,500),at:now()},updatedAt:now()},{merge:true});return{state:'paused',reason:String(reason),code:String(code)};}
  async function handleStatus(item){
    let id=callbackId(item);const db=await database();
    if(!id&&item?.id){const index=await db.collection('ae_whatsapp_video_status_index').doc(hash(item.id)).get();id=index.data()?.attemptId;}
    if(!id||!['sent','delivered','read','failed'].includes(item?.status))return false;
    const ref=db.collection(ATTEMPTS).doc(id),statusAt=Number(item.timestamp)*1000||now(),error=item.errors?.[0],code=Number(error?.code)||0;
    const outcome=await db.runTransaction(async tx=>{
      const [doc,config]=await Promise.all([tx.get(ref),tx.get(configRef(db))]);const a=doc.data();
      if(!doc.exists||a.campaignId!==campaign.campaignId||!item.recipient_id||hash(phoneKey(item.recipient_id))!==a.phoneHash||a.messageId&&a.messageId!==item.id)return{matched:false};
      const ranks={reserved:0,accepted:1,unconfirmed:1,sent:2,failed:3,delivered:4,read:5};
      if((ranks[a.status]||0)>(ranks[item.status]||0))return{matched:true,ignored:true};
      tx.update(ref,{status:item.status,messageId:item.id,providerStatusAt:statusAt,...(item.status==='sent'?{providerSentAt:statusAt}:{}),errorCode:code||null,error:code?String(error.error_data?.details||error.title||error.message||'Meta delivery failed').slice(0,500):null});
      tx.set(recipients(db).doc(a.phoneHash),{customerId:a.customerId,status:item.status,lastAttemptId:id,lastAttemptAt:a.createdAt,errorCode:code||null},{merge:true});
      if(item.status==='failed'&&BLOCKS.has(code)&&config.exists)tx.update(configRef(db),{status:'paused',pause:{code:String(code),reason:String(error.error_data?.details||error.title||error.message||'Meta blocked sending').slice(0,500),at:now()},updatedAt:now()});
      return{matched:true,attempt:a};
    });
    if(!outcome.matched)return false;if(outcome.ignored)return true;
    await repo.status(id,item.status,item.id,code,String(error?.error_data?.details||error?.title||error?.message||'').slice(0,500),new Date(statusAt).toISOString());
    return true;
  }
  async function step({owner,dryRun=false}){
    const stop=(reason,code='AE_QUEUE_CHECK')=>dryRun?Promise.resolve({state:'paused',reason,code}):pause(reason,code);
    if(!/^[-\w:]{1,150}$/.test(owner||''))throw Error('Invalid queue run');
    const db=await database(),ref=configRef(db);
    const cfg=(await ref.get()).data();if(!cfg||cfg.enabled!==true)return{state:'disabled'};
    if(cfg.status!=='active')return{state:cfg.status||'paused',pause:cfg.pause||null};
    if(!dryRun){const lease=await db.runTransaction(async tx=>{const doc=await tx.get(ref),c=doc.data();if(c.status!=='active')return{state:c.status,pause:c.pause||null};if(c.leaseUntil>now()&&c.leaseOwner!==owner)return{state:'busy'};tx.update(ref,{leaseOwner:owner,leaseUntil:now()+90000,lastCheckedAt:now()});return null});if(lease)return lease;}
    if(cfg.pendingAttemptId){
      const pendingRef=db.collection(ATTEMPTS).doc(cfg.pendingAttemptId),pending=(await pendingRef.get()).data();
      if(!pending)return stop('A reserved delivery record is missing. Review before continuing.');
      const ready=['delivered','read','failed','skipped'].includes(pending.status)||pending.status==='sent'&&now()-(pending.providerSentAt||now())>=5000;
      if(!ready){if(now()-pending.createdAt>120000)return stop('No definitive Meta status arrived for the last message. Do not resend it.','AE_UNCONFIRMED');return{state:'waiting_for_status',retryAfterSeconds:5};}
      if(!dryRun)await db.runTransaction(async tx=>{const c=(await tx.get(ref)).data();if(c.pendingAttemptId===cfg.pendingAttemptId)tx.update(ref,{pendingAttemptId:null});});
    }
    const original=(await db.collection('ae_whatsapp_marketing_campaigns').doc(campaign.campaignId).get()).data();
    if(original?.payloadHash!==campaign.payloadHash||original?.mediaId!==campaign.mediaId)return stop('The approved campaign/video identity changed.','AE_CAMPAIGN_MISMATCH');
    let health;try{health=await meta.inspect(campaign.mediaId);}catch{return stop('Meta account, template or video checks failed; no messages were sent.','AE_META_CHECK');}
    if(!health.available||!health.templateApproved||!health.mediaValid||!Number.isFinite(health.limit)||health.limit<1)return stop('Meta sending, template, media or limit is unavailable.','AE_META_UNAVAILABLE');
    const limit=Math.min(250,Number(cfg.maxRecipients)||250,health.limit),reserve=Math.min(25,Math.max(0,Number(cfg.capacityReserve)||0)),cutoff=now()-DAY;
    const [recent,history,customers,saved,budget]=await Promise.all([repo.recent(new Date(cutoff).toISOString()),repo.history(),repo.customers(cfg.audienceCutoff),recipients(db).get(),db.collection(BUDGET).where('at','>=',cutoff).get()]);
    const used=new Set(recent.map(r=>hash(phoneKey(r.recipient))));for(const d of budget.docs)used.add(d.data().phoneHash);
    const available=Math.max(0,limit-reserve-used.size);if(available<=0)return{state:'quota_wait',limit,observedUsed:used.size,reservedForOtherMessages:reserve,available:0};
    const previous=historyByPhone(history),states=new Map(saved.docs.map(d=>[d.id,d.data()])),unique=new Set(),counts={received:0,uncertain:0,cooldown:0,invalid:0,excluded:0};
    const candidates=[];
    for(const c of customers){const phone=phoneKey(c.phone),key=hash(phone),h=previous.get(phone),state=states.get(key);if(unique.has(key))continue;unique.add(key);
      if(!/^[1-9]\d{9,14}$/.test(phone)){counts.invalid++;continue;}
      if(h?.received||['delivered','read'].includes(state?.status)){counts.received++;continue;}
      if(h?.uncertain||['reserved','accepted','sent','unconfirmed'].includes(state?.status)){counts.uncertain++;continue;}
      if(h&&h.lastAt>cutoff||state?.lastAttemptAt>cutoff){counts.cooldown++;continue;}
      if([130472,131026,131050].includes(h?.lastCode)||['opted_out','no_consent','failed','skipped'].includes(state?.status)){counts.excluded++;continue;}
      candidates.push({customer:c,phone,key,priority:!h?0:h.lastCode===131048?1:2});
    }
    candidates.sort((a,b)=>a.priority-b.priority||a.customer.id.localeCompare(b.customer.id));
    if(dryRun)return{state:'preview',limit,observedUsed:used.size,reservedForOtherMessages:reserve,available,candidatesToRecheck:candidates.length,excluded:counts};
    if(!candidates.length){const state=counts.cooldown||counts.uncertain?'waiting_for_eligibility':'completed';if(state==='completed')await ref.update({status:'completed',completedAt:now()});return{state,excluded:counts};}
    const chosen=candidates[0],fresh=await repo.customer(chosen.customer.id),preference=fresh?await preferences.inspect(fresh):null;
    if(!fresh||phoneKey(fresh.phone)!==chosen.phone||!strictConsent(fresh,preference)){await recipients(db).doc(chosen.key).set({customerId:chosen.customer.id,status:preference?.status==='opted_out'?'opted_out':'no_consent',checkedAt:now()},{merge:true});return{state:'skipped_consent'};}
    const id=uuid(),attempt=db.collection(ATTEMPTS).doc(id),budgetRef=db.collection(BUDGET).doc(id),createdAt=now();
    const claimed=await db.runTransaction(async tx=>{
      const [config,person]=await Promise.all([tx.get(ref),tx.get(recipients(db).doc(chosen.key))]);const c=config.data(),p=person.data();
      if(c.status!=='active'||c.leaseOwner!==owner||c.leaseUntil<=now()||c.pendingAttemptId)return false;
      if(p&&(['reserved','accepted','sent','delivered','read','unconfirmed'].includes(p.status)||p.lastAttemptAt>now()-DAY))return false;
      tx.set(attempt,{campaignId:campaign.campaignId,customerId:fresh.id,phoneHash:chosen.key,status:'reserved',createdAt,owner});
      tx.set(recipients(db).doc(chosen.key),{customerId:fresh.id,status:'reserved',lastAttemptId:id,lastAttemptAt:createdAt});
      tx.set(budgetRef,{phoneHash:chosen.key,at:createdAt,campaignId:campaign.campaignId});tx.update(ref,{pendingAttemptId:id});return true;
    });if(!claimed)return{state:'busy'};
    try{await repo.insert(id,fresh,chosen.phone);}catch{return stop('Delivery log could not be reserved; nothing was sent.','AE_LOG_FAILED');}
    const latest=await repo.customer(fresh.id),latestPreference=latest?await preferences.inspect(latest):null,current=(await ref.get()).data();
    if(current.status!=='active'||!latest||phoneKey(latest.phone)!==chosen.phone||!strictConsent(latest,latestPreference)){await attempt.update({status:'skipped'});await recipients(db).doc(chosen.key).set({status:'opted_out'},{merge:true});await repo.status(id,'failed',null,'AE_NOT_SENT','Consent changed or queue paused before send',new Date(now()).toISOString());return{state:'skipped_before_send'};}
    const result=await meta.send({phone:chosen.phone,name:String(latest.name||'Customer').replace(/\s+/g,' ').trim().slice(0,100)||'Customer',mediaId:campaign.mediaId,attemptId:id});
    if(result.accepted){
      await db.runTransaction(async tx=>{const currentAttempt=(await tx.get(attempt)).data();tx.update(attempt,{messageId:result.messageId,acceptedAt:now(),...(currentAttempt.status==='reserved'?{status:'accepted'}:{})});tx.set(db.collection('ae_whatsapp_video_status_index').doc(hash(result.messageId)),{attemptId:id});});
      await repo.accepted(id,result.messageId,new Date(now()).toISOString());
      await recordOutgoing({phone:chosen.phone,metaMessageId:result.messageId,type:'template',template:{name:campaign.templateName,language:campaign.language,components:result.components},source:'automation',automationType:'announcement',status:'sent'}).catch(()=>{});
      return{state:'accepted',attemptId:id,remainingAtReservation:available-1};
    }
    if(result.unknown){await db.runTransaction(async tx=>{const a=(await tx.get(attempt)).data();if(a.status==='reserved')tx.update(attempt,{status:'unconfirmed',error:result.error});});return stop(result.error,'AE_UNCONFIRMED');}
    await handleStatus({id:result.messageId||'rejected:'+id,recipient_id:chosen.phone,biz_opaque_callback_data:'ae_video:'+id,status:'failed',timestamp:String(Math.floor(now()/1000)),errors:[{code:result.code,title:result.error}]});
    return BLOCKS.has(result.code)?{state:'paused',code:String(result.code),reason:result.error}:{state:'rejected',code:String(result.code)};
  }
  async function status(){const db=await database(),cfg=(await configRef(db).get()).data();const attempts=await db.collection(ATTEMPTS).where('campaignId','==',campaign.campaignId).get(),today=new Date(now()+19800000).toISOString().slice(0,10),counts={};for(const d of attempts.docs){const a=d.data();if(new Date(a.createdAt+19800000).toISOString().slice(0,10)===today)counts[a.status]=(counts[a.status]||0)+1;}return{campaignId:campaign.campaignId,dateIST:today,status:cfg?.status||'disabled',pause:cfg?.pause||null,maxRecipients:cfg?.maxRecipients||250,capacityReserve:cfg?.capacityReserve||0,pendingAttemptId:cfg?.pendingAttemptId||null,today:counts};}
  return{step,handleStatus,status,pause};
}
module.exports={createVideoDaily,callbackId,strictConsent,BLOCKS,CONFIG,ATTEMPTS,BUDGET};
