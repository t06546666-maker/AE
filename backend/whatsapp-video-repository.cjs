const {phoneKey}=require('./customer-whatsapp-preferences.cjs');
const campaign=require('./whatsapp-video-campaign.json');
async function collect(make){const out=[];for(let start=0;;start+=500){const result=await make().range(start,start+499);if(result.error)throw Error('WhatsApp queue data unavailable');out.push(...(result.data||[]));if((result.data||[]).length<500)return out;if(out.length>=20000)throw Error('Queue query requires a narrower scope');}}
function createVideoRepository(db){return{
  customers:cutoff=>collect(()=>db.from('customers').select('id,name,phone,whatsapp_enabled,whatsapp_opt_in_at,created_at').lte('created_at',cutoff).order('id')),
  history:()=>collect(()=>db.from('whatsapp_messages').select('id,recipient,status,error_code,created_at,status_timestamp,meta_message_id').eq('template_name',campaign.templateName).order('id')),
  recent:cutoff=>collect(()=>db.from('whatsapp_messages').select('recipient,status,created_at,status_timestamp').or('created_at.gte.'+cutoff+',status_timestamp.gte.'+cutoff).order('id')),
  async customer(id){const r=await db.from('customers').select('id,name,phone,whatsapp_enabled,whatsapp_opt_in_at').eq('id',id).maybeSingle();if(r.error)throw Error('Could not recheck consent');return r.data;},
  async insert(attemptId,customer,phone){const r=await db.from('whatsapp_messages').insert({id:attemptId,customer_id:customer.id,recipient:phone,template_name:campaign.templateName,message_type:'offer',status:'queued'});if(r.error)throw Error('Could not reserve the delivery log');},
  async accepted(id,messageId,at){const r=await db.from('whatsapp_messages').update({meta_message_id:messageId,status:'sent',updated_at:at}).eq('id',id).eq('status','queued');if(r.error)throw Error('Could not record Meta acceptance');},
  async status(id,status,messageId,code,error,at){const r=await db.from('whatsapp_messages').update({status,...(messageId?{meta_message_id:messageId}:{}),error_code:code?String(code):null,error_message:error||null,status_timestamp:at,updated_at:at}).eq('id',id);if(r.error)throw Error('Could not record delivery status');},
};}
function historyByPhone(rows){const result=new Map();for(const row of rows){const phone=phoneKey(row.recipient),v=result.get(phone)||{received:false,uncertain:false,lastAt:0,lastCode:0};if(['delivered','read'].includes(row.status))v.received=true;if(['sent','queued'].includes(row.status))v.uncertain=true;const time=Date.parse(row.created_at)||0;if(time>=v.lastAt){v.lastAt=time;v.lastCode=Number(row.error_code)||0;}result.set(phone,v);}return result;}
module.exports={createVideoRepository,historyByPhone,collect};
