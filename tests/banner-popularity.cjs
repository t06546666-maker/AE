const assert=require('node:assert/strict');
const {bannerPopularity}=require('../backend/banner-popularity.cjs');
(async()=>{
 let calls=0;const queries=[];
 const db={from(table){assert.equal(table,'orders');calls++;const q={};queries.push(q);return {select(columns,options){assert.equal(columns,'id');assert.deepEqual(options,{count:'exact',head:true});return this;},eq(field,id){assert.equal(field,'merchant_id');q.id=id;return this;},gte(field,date){assert.equal(field,'created_at');q.from=date;return this;},lte(field,date){q.to=date;return this;},gt(field,value){assert.equal(field,'amount');assert.equal(value,0);return Promise.resolve({count:q.id==='busy'?20:0,error:null});}};}};
 const now=Date.parse('2026-11-29T12:00:00Z');
 const [a,b]=await Promise.all([bannerPopularity(db,['new','busy','busy'],now),bannerPopularity(db,['busy','new'],now)]);
 assert.equal(calls,2);assert.equal(a.get('busy'),1);assert.equal(a.get('new'),0);assert.deepEqual(a,b);
 assert.equal(queries[0].from,'2026-10-30T12:00:00.000Z');assert.equal(queries[0].to,new Date(now).toISOString());
 await bannerPopularity(db,['busy','new'],now+599999);assert.equal(calls,2);
 await bannerPopularity(db,['busy','new'],now+600001);assert.equal(calls,4);
 const broken={from(){throw Error('offline');}};assert.equal((await bannerPopularity(broken,['shop'],now)).size,0);
 assert.equal((await bannerPopularity(null,['shop'],now)).size,0);
 console.log('PASS: 30-day completed purchase counts, positive amounts, no customer data, concurrent caching, expiry and safe fallback');
})().catch(e=>{console.error(e);process.exit(1)});
