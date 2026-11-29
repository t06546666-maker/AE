// A fresh app/web session gets a new order; polling and Home navigation keep it.
const sessionSeed = Math.floor(Math.random() * 0xffffffff);
function rank(id: string, seed: number) {
  let hash = seed >>> 0;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619) >>> 0;
  hash ^= hash >>> 16; hash = Math.imul(hash, 0x7feb352d); hash ^= hash >>> 15;
  return hash >>> 0;
}
export function orderSessionBanners<T extends {id:string;distance?:number|null;popularityScore?:number}>(banners:T[],hasLocation:boolean,seed=sessionSeed):T[] {
  const distances=banners.flatMap(b=>typeof b.distance==='number'&&Number.isFinite(b.distance)&&b.distance>=0?[b.distance]:[]);
  // Prefer shops within 10 km. Outside covered areas, use the nearest 5 km band.
  const nearest=distances.length?Math.min(...distances):Infinity;
  const limit=nearest<=10?10:nearest+5;
  const nearby=(b:T)=>hasLocation&&typeof b.distance==='number'&&Number.isFinite(b.distance)&&b.distance>=0&&b.distance<=limit;
  const ordered=[...banners].sort((a,b)=>Number(nearby(b))-Number(nearby(a))||rank(a.id,seed)-rank(b.id,seed)||a.id.localeCompare(b.id));
  // 70% fair random starts; 30% starts favour the most-used eligible shop.
  // Popularity never moves a distant shop ahead of the local pool.
  const local=ordered.filter(nearby),pool=local.length?local:ordered;
  if(rank('popular-start',seed)/0x100000000<0.3){
    const score=(b:T)=>typeof b.popularityScore==='number'&&Number.isFinite(b.popularityScore)?Math.max(0,b.popularityScore):0;
    const popular=[...pool].sort((a,b)=>score(b)-score(a)||rank(a.id,seed)-rank(b.id,seed));
    if(popular.length&&score(popular[0])>0){const chosen=ordered.findIndex(b=>b.id===popular[0].id);[ordered[0],ordered[chosen]]=[ordered[chosen],ordered[0]];}
  }
  return ordered;
}
