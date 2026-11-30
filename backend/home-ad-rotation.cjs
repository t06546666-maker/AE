const crypto=require('node:crypto');
const {loadBannersFromStorage,calculateDistance}=require('./ad-banners.cjs');
const {bannerPopularity}=require('./banner-popularity.cjs');
function rotateIds(ids,ads,scores,coords,random=Math.random){
 const byId=new Map(ads.filter(b=>b.active).map(b=>[b.id,b]));
 const shuffled=ids.filter(id=>byId.has(id));
 for(let i=shuffled.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}
 const hasLocation=Number.isFinite(coords?.latitude)&&Math.abs(coords.latitude)<=90&&Number.isFinite(coords?.longitude)&&Math.abs(coords.longitude)<=180;
 if(hasLocation){const distance=id=>{const b=byId.get(id);return calculateDistance(coords.latitude,coords.longitude,b.latitude,b.longitude);};const nearest=Math.min(...shuffled.map(distance));const limit=nearest<=10?10:nearest+5;shuffled.sort((a,b)=>Number(Number.isFinite(distance(b))&&distance(b)<=limit)-Number(Number.isFinite(distance(a))&&distance(a)<=limit));}
 let pool=shuffled;
 if(hasLocation&&shuffled.length){const distance=id=>{const b=byId.get(id);return calculateDistance(coords.latitude,coords.longitude,b.latitude,b.longitude);};const nearest=Math.min(...shuffled.map(distance));const limit=nearest<=10?10:nearest+5;const local=shuffled.filter(id=>Number.isFinite(distance(id))&&distance(id)<=limit);if(local.length)pool=local;}
 if(random()<.3&&pool.length){const best=Math.max(...pool.map(id=>scores.get(byId.get(id).merchantId)||0));if(best>0){const chosen=pool.find(id=>(scores.get(byId.get(id).merchantId)||0)===best);const index=shuffled.indexOf(chosen);[shuffled[0],shuffled[index]]=[shuffled[index],shuffled[0]];}}
 return shuffled;
}
async function rotatedAppContent(content,supabase,query={}){
 const ids=content.carouselAppIds??content.carouselIds;
 if(!Array.isArray(ids)||ids.length<2)return content;
 try{
  const ads=await loadBannersFromStorage(supabase);
  const candidates=ads.filter(b=>ids.includes(b.id)&&b.active);
  const scores=await bannerPopularity(supabase,candidates.map(b=>b.merchantId));
  const coords={latitude:query.latitude==null?NaN:Number(query.latitude),longitude:query.longitude==null?NaN:Number(query.longitude)};
  const random=()=>crypto.randomInt(0,0x100000000)/0x100000000;
  return {...content,carouselAppIds:rotateIds(ids,candidates,scores,coords,random)};
 }catch{return content;}
}
module.exports={rotateIds,rotatedAppContent};
