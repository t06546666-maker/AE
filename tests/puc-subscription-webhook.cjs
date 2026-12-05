const assert = require('node:assert/strict');
const crypto = require('node:crypto');
process.env.RAZORPAY_PUC_MONTHLY_PLAN_ID = 'plan_test';
process.env.RAZORPAY_PUC_WEBHOOK_SECRET = 'test-only-webhook-secret';
const { registerPucSubscription } = require('../backend/puc-subscription.cjs');
const merchantId = '11111111-1111-4111-8111-111111111111';
const events = new Set();
let updates = 0;
const db = { from(table) {
  let eventId, inserted;
  return {
    insert(value) { inserted=value; return this; },
    update() { updates++; return this; },
    select() { return this; },
    eq(key,value) { if(key==='event_id')eventId=value; return this; },
    async maybeSingle() {
      if(table==='merchants')return {data:{id:merchantId}};
      if(inserted) {
        if(events.has(inserted.event_id))return {error:{code:'23505'}};
        events.add(inserted.event_id); return {data:{event_id:inserted.event_id}};
      }
      return {data:events.has(eventId)?{event_id:eventId}:null};
    }
  };
}};
let webhook;
registerPucSubscription({get(){},post(path,...handlers){if(path==='/api/webhooks/razorpay/puc')webhook=handlers.at(-1);}}, {
  db,auth(){},merchantRole(){},razorpay:{subscriptions:{async fetch(){return {
    plan_id:'plan_test',status:'active',current_end:1800000000,
    notes:{merchant_id:merchantId,monthly_amount_paise:'35000'}
  };}}}
});
const body={event:'subscription.charged',payload:{subscription:{entity:{id:'sub_test',notes:{merchant_id:merchantId}}},payment:{entity:{id:'pay_test',created_at:1790000000}}}};
const rawBody=Buffer.from(JSON.stringify(body));
const signature=crypto.createHmac('sha256',process.env.RAZORPAY_PUC_WEBHOOK_SECRET).update(rawBody).digest('hex');
const request=(id='evt_test')=>({body,rawBody,headers:{'x-razorpay-signature':signature,...(id?{'x-razorpay-event-id':id}:{})}});
async function invoke(req){const res={sendStatus(code){this.code=code;return this;}};await webhook(req,res);return res.code;}
(async()=>{
  assert.equal(await invoke(request()),200,'Razorpay header event ID must work without body.id');
  assert.equal(updates,1);
  assert.equal(await invoke(request()),200,'duplicate delivery is acknowledged');
  assert.equal(updates,1,'duplicate delivery must not apply twice');
  assert.equal(await invoke(request(null)),400,'missing event ID is rejected');
  const bad=request('evt_bad');bad.headers['x-razorpay-signature']='0'.repeat(64);
  assert.equal(await invoke(bad),401,'invalid signature is rejected');
  assert.equal(updates,1);
  console.log('PASS: signed Razorpay header event IDs, duplicate delivery, missing ID and invalid signature');
})().catch(error=>{console.error(error);process.exitCode=1;});
