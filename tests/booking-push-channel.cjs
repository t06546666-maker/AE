const assert=require('node:assert/strict');
const {bookingNotificationOptions}=require('../backend/booking-push-channel.cjs');
for(const type of ['salon_booking','salon_booking_cancelled'])assert.deepEqual(bookingNotificationOptions({type}),{channelId:'ae_booking_alerts_v1',sound:'ae_booking_alert'});
for(const type of ['purchase','coupon_redeemed','shop_checkout','salon_booking_confirmed'])assert.deepEqual(bookingNotificationOptions({type}),{channelId:'ae_notifications',sound:'default'});
console.log('PASS: merchant booking alerts use native sound channel; other notifications unchanged');
