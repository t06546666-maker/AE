// Only non-personal catalog responses may be reused by the same browser.
// Never put authenticated responses in a shared CDN cache.
const ages=new Map([
 ['/api/customer/banners',60],
 ['/api/customer/categories',300],
 ['/api/customer/merchants',60],
 ['/api/customer/offers',60],
]);
function catalogBrowserCache(req,res,next){
 const age=ages.get(req.path);
 if(req.method!=='GET'||!age)return next();
 const json=res.json;
 res.json=function(body){
  if(this.statusCode===200&&body&&typeof body==='object'&&body.success!==false&&!body.error){
   const openingAd=req.path==='/api/customer/banners'&&require('./native-start-banner.cjs').isNativeBannerOrigin(req.get?.('Origin')||req.headers?.origin||'');
   this.setHeader('Cache-Control',openingAd?'private, no-store':`private, max-age=${age}, must-revalidate`);
   this.vary('Authorization');
  }
  return json.call(this,body);
 };
 next();
}
module.exports={catalogBrowserCache};
