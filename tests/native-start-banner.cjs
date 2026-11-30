const assert=require('node:assert/strict');
const {nativeStartBanner:pick}=require('../backend/native-start-banner.cjs');
const ads=[{id:'yumi',distance:2,popularityScore:.1},{id:'other',distance:4,popularityScore:.5},{id:'far',distance:90,popularityScore:1}];
assert.equal(pick(ads,null,'https://www.affiliateae.co.in'),ads);
for(const origin of ['https://localhost','http://localhost','capacitor://localhost']){
 for(let i=0;i<100;i++){const result=pick(ads,null,origin);assert.equal(result.length,1);assert.notEqual(result[0].id,'far');}
 assert.deepEqual(pick(ads,[],origin),[]);
 assert.equal(pick(ads,['yumi'],origin)[0].id,'yumi');
}
let values=[.1,.5];assert.equal(pick(ads,null,'https://localhost',()=>values.shift())[0].id,'other');
const starts=new Set(Array.from({length:100},()=>pick(ads,null,'https://localhost')[0].id));assert.equal(starts.size,2);
assert.deepEqual(pick([],null,'https://localhost'),[]);
const {catalogBrowserCache}=require('../backend/catalog-browser-cache.cjs');let header;
const res={statusCode:200,setHeader(k,v){if(k==='Cache-Control')header=v;},vary(){},json(){}};
catalogBrowserCache({method:'GET',path:'/api/customer/banners',headers:{origin:'https://localhost'}},res,()=>{});res.json({banners:ads});assert.equal(header,'private, no-store');
console.log('PASS: native response contains one final nearby/random/popular selection, web carousel preserved and fresh openings are not browser-cached');
