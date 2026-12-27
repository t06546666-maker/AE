const fs=require('node:fs'),assert=require('node:assert/strict');
const source=fs.readFileSync('server.js','utf8'),start=source.indexOf("app.put('/api/merchants/:id/reward-settings'");
const code=source.slice(start,source.indexOf("app.get('/api/webhooks/whatsapp'",start));
const rules=require('../backend/shop-reward-rules.cjs');let stored={pointsPer100:10,discountType:'percentage',discountValue:5,minimumBillAmount:100},writes=0,handler;
new Function('app','requireAuth','require','checkoutBillDatabase','supabaseAdmin',code)({put:(path,...h)=>handler=h.at(-1)},()=>{},()=>({load:async()=>stored,save:async args=>{stored=rules.normalize(args.policy);writes++}}),()=>{},{}) ;
async function call(body,merchant='shop',role='merchant'){const res={code:200,status(n){this.code=n;return this},json(v){this.body=v;return this}};await handler({auth:{profile:{role,merchant_id:merchant,id:'owner'}},params:{id:'shop'},body:{earn_points_per_100:10,redeem_discount_per_100:5,redeem_flat_amount:50,...body}},res);return res;}
(async()=>{
 assert.equal((await call({redeem_discount_type:'none',minimumBillAmount:500})).code,200);assert.equal(stored.discountType,'none');assert.equal(stored.minimumBillAmount,500);
 assert.equal((await call({redeem_discount_type:'flat',redeem_flat_amount:30,minimumBillAmount:'300.50'})).code,200);assert.equal(stored.discountValue,30);assert.equal(stored.minimumBillAmount,300.5);
 for(const minimumBillAmount of [0,-1,true,'',null,Infinity,'20.001']){const before=writes;assert.equal((await call({minimumBillAmount})).code,400);assert.equal(writes,before)}
 assert.equal((await call({redeem_discount_type:'percentage'})).code,200);assert.equal(stored.minimumBillAmount,300.5,'Older clients preserve saved minimum');assert.equal((await call({},'other')).code,403);
 assert.equal((await call({checkoutConfirmationRequired:true})).code,200);assert.equal(stored.checkoutConfirmationRequired,true);
 assert.equal((await call({checkoutConfirmationRequired:'on'})).code,400);
 const before=writes;assert.equal((await call({checkoutConfirmationRequired:false},'shop','counter_staff')).code,403);assert.equal(writes,before);
 console.log('PASS: Reward Settings saves No discount, minimum bill and the owner-only OK switch, rejects invalid values, preserves minimum for old clients and enforces shop ownership.');
})().catch(e=>{console.error(e);process.exitCode=1});
