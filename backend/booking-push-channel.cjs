function bookingNotificationOptions(data={}) {
 return ['salon_booking','salon_booking_cancelled'].includes(data.type)
  ? {channelId:'ae_booking_alerts_v1',sound:'ae_booking_alert'}
  : {channelId:'ae_notifications',sound:'default'};
}
module.exports={bookingNotificationOptions};
