const assert=require('node:assert/strict');
const campaign=require('../backend/campaign-discounts.cjs'),entry=require('../backend/customer-entry-discounts.cjs');
const F='11111111-1111-4111-8111-111111111111',Y='22222222-2222-4222-8222-222222222222';
const config={enabled:true,revision:1,minimumPurchase:50,shops:[{merchantId:F,enabled:true,amount:10,minimumPurchase:30},{merchantId:Y,enabled:true,amount:20}]},data=new Map([['ae_campaign_discount_settings/campaign',config]]);
const ref=key=>({key,get:async()=>snap(key)}),snap=key=>({exists:data.has(key),data:()=>structuredClone(data.get(key))});
const db={collection:n=>({doc:id=>ref(n+'/'+(id||'audit'))}),runTransaction:fn=>fn({get:async r=>snap(r.key),set:(r,v)=>data.set(r.key,structuredClone(v))})},database=async()=>db;
const routes={},sql={from:()=>({select(){return this},in:async()=>({data:[{id:F,name:'Frovia'},{id:Y,name:'Yumi'}]})})};campaign.register({get(){},put:(url,...h)=>routes[url]=h.at(-1)},{database,supabase:sql});
async function save(body){const res={code:200,set(){},status(c){this.code=c;return this},json(b){this.body=b}};await routes['/api/admin/campaign-discounts']({body,auth:{profile:{id:'admin'}}},res);return res;}
(async()=>{
 assert.equal((await campaign.current(database,F)).minimumPurchase,30);assert.equal((await campaign.current(database,Y)).minimumPurchase,50);
 for(const [bill,expected] of [[29.99,0],[30,10],[49.99,10],[50,10]])assert.equal((await entry.prepare({database,merchantId:F,operationKey:'bill-'+bill,amount:bill,phone:'test',rate:10,location:'In-store'})).campaignDiscount,expected);
 for(const [bill,expected] of [[30,0],[49.99,0],[50,20]])assert.equal((await campaign.prepare({database,merchantId:Y,operationKey:'y-'+bill,bill,regularDiscount:0,context:{}})).campaignDiscount,expected);
 const oldClient={...config,shops:config.shops.map(({minimumPurchase,...row})=>row)};assert.equal((await save(oldClient)).body.success,true);assert.equal((await campaign.current(database,F)).minimumPurchase,30,'older Admin saves cannot erase Frovia override');assert.equal((await campaign.current(database,Y)).minimumPurchase,50);
 let current=data.get('ae_campaign_discount_settings/campaign');assert.equal((await save({...current,shops:current.shops.map(s=>({...s,minimumPurchase:s.merchantId===F?-1:undefined}))})).code,400);
 assert.equal((await save({...current,shops:current.shops.map(s=>s.merchantId===F?{...s,minimumPurchase:null}:s)})).body.success,true);assert.equal((await campaign.current(database,F)).minimumPurchase,50,'explicit null restores shared default');
 assert.equal((await entry.prepare({database,merchantId:F,operationKey:'bill-30',amount:30,phone:'test',rate:10,location:'In-store'})).campaignDiscount,10,'existing quote stays frozen');
 console.log('PASS: Frovia-only inclusive INR 30 boundary, shared INR 50 fallback, separate discount amounts, customer-entry quotes, old Admin saves preserve overrides, invalid inputs rejected, explicit reset and immutable existing quotes.');
})().catch(e=>{console.error(e);process.exitCode=1;});
