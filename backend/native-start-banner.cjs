function isNativeBannerOrigin(origin){return ['https://localhost','http://localhost','capacitor://localhost'].includes(origin);}
function nativeStartBanner(banners,ids,origin,random=Math.random){
 if(!isNativeBannerOrigin(origin))return banners;
 const eligible=Array.isArray(ids)?banners.filter(b=>ids.includes(b.id)):banners;
 if(!eligible.length)return [];
 const known=eligible.filter(b=>typeof b.distance==='number'&&Number.isFinite(b.distance)&&b.distance>=0);
 const nearest=known.length?Math.min(...known.map(b=>b.distance)):Infinity;
 const limit=nearest<=10?10:nearest+5;
 const pool=known.length?known.filter(b=>b.distance<=limit):eligible;
 let choices=pool;
 if(random()<.3){const score=b=>Number.isFinite(b.popularityScore)?Math.max(0,b.popularityScore):0;const best=Math.max(...pool.map(score));if(best>0)choices=pool.filter(b=>score(b)===best);}
 return [choices[Math.floor(random()*choices.length)]];
}
module.exports={isNativeBannerOrigin,nativeStartBanner};
