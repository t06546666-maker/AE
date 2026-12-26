const axios=require('axios');
const campaign=require('./whatsapp-video-campaign.json');
function createVideoMeta(getConfig,http=axios){
  function connection(){const c=getConfig();if(!c.token||!c.phoneId)throw Error('WhatsApp credentials unavailable');return{...c,api:'https://graph.facebook.com/'+(c.apiVersion||'v23.0'),headers:{Authorization:'Bearer '+c.token}};}
  return{
    async inspect(mediaId){
      const c=connection();
      const [phone,template,media]=await Promise.all([
        http.get(c.api+'/'+c.phoneId,{headers:c.headers,params:{fields:'health_status,quality_rating,whatsapp_business_manager_messaging_limit'},timeout:15000}),
        http.get(c.api+'/'+campaign.templateId,{headers:c.headers,params:{fields:'name,status,category,language,components'},timeout:15000}),
        http.get(c.api+'/'+mediaId,{headers:c.headers,timeout:15000}),
      ]);
      const t=template.data,p=phone.data,tier=p.whatsapp_business_manager_messaging_limit;
      const limit=tier==='TIER_UNLIMITED'?Number.MAX_SAFE_INTEGER:Number(String(tier).match(/^TIER_(\d+)$/)?.[1]);
      return{limit,available:p.health_status?.can_send_message==='AVAILABLE',quality:p.quality_rating,templateApproved:t.status==='APPROVED'&&t.category==='MARKETING'&&t.name===campaign.templateName&&t.language===campaign.language&&t.components?.some(c=>c.type==='HEADER'&&c.format==='VIDEO')&&t.components?.some(c=>c.type==='BODY'&&c.text===campaign.bodyText),mediaValid:media.data.id===mediaId&&media.data.mime_type==='video/mp4',templateStatus:t.status};
    },
    async send({phone,name,mediaId,attemptId}){
      const c=connection();
      const components=[{type:'header',parameters:[{type:'video',video:{id:mediaId}}]},{type:'body',parameters:[{type:'text',text:name},{type:'text',text:campaign.updateText}]}];
      try{const response=await http.post(c.api+'/'+c.phoneId+'/messages',{messaging_product:'whatsapp',to:phone,type:'template',biz_opaque_callback_data:'ae_video:'+attemptId,template:{name:campaign.templateName,language:{code:campaign.language},components}},{headers:c.headers,timeout:20000});const id=response.data.messages?.[0]?.id;return id?{accepted:true,messageId:id,components}:{unknown:true,error:'Meta returned no message reference'};}
      catch(e){const error=e.response?.data?.error;return error?{accepted:false,code:Number(error.code)||0,error:String(error.error_data?.details||error.message||'Meta rejected the message').slice(0,500)}:{unknown:true,error:'The send response was not confirmed; this recipient will not be retried automatically'};}
    },
  };
}
module.exports={createVideoMeta};
