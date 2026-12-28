// Supporting APNs metadata for the existing AE backend. Does not modify any
// Android notification options. Deploy with the reviewed backend patch below.
function apnsOptions(data={},imageUrl=null,now=Date.now()){
 const booking=['salon_booking','salon_booking_cancelled','salon_booking_rescheduled'].includes(data.type);
 return{
  headers:{'apns-push-type':'alert','apns-priority':'10',...(data.type==='shop_checkout'?{'apns-expiration':String(Math.floor(now/1000)+600)}:{})},
  payload:{aps:{sound:booking?'ae_booking_alert.wav':'default',...(imageUrl?{'mutable-content':1}:{})}},
  ...(imageUrl?{fcmOptions:{imageUrl}}:{})
 };
}
module.exports={apnsOptions};
