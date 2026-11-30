const assert=require('node:assert/strict');
const {catalogBrowserCache}=require('../backend/catalog-browser-cache.cjs');
function simulate(path,status=200,body={success:true},method='GET'){
 const headers={'Cache-Control':'no-store'};let sent,next=false;
 const res={statusCode:status,setHeader(k,v){headers[k]=v;},vary(k){headers.Vary=k;},json(v){sent=v;return this;}};
 catalogBrowserCache({path,method},res,()=>next=true);res.json(body);
 assert.ok(next);assert.equal(sent,body);return headers;
}
for(const path of ['/api/customer/banners','/api/customer/offers','/api/customer/merchants']){
 assert.equal(simulate(path)['Cache-Control'],'private, max-age=60, must-revalidate');
 assert.equal(simulate(path).Vary,'Authorization');
 for(const status of [400,401,403,500])assert.equal(simulate(path,status)['Cache-Control'],'no-store');
 assert.equal(simulate(path,200,{error:'failed'})['Cache-Control'],'no-store');
 assert.equal(simulate(path,200,{success:false})['Cache-Control'],'no-store');
 assert.equal(simulate(path,200,{},'POST')['Cache-Control'],'no-store');
}
assert.equal(simulate('/api/customer/categories')['Cache-Control'],'private, max-age=300, must-revalidate');
for(const path of ['/api/customer/home-content','/api/customer/dashboard','/api/customer/transactions','/api/customer/shop-coupon','/api/admin/counter-staff/report','/api/checkout'])assert.equal(simulate(path)['Cache-Control'],'no-store');
console.log('PASS: short catalog cache, auth isolation, no shared CDN caching, uncached errors, purchases, balances, coupons and random home selection');
