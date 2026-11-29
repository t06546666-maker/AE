// Cache counts only (never customer/order details); share in-flight reads per server.
const caches=new WeakMap();
const TTL=10*60*1000;
async function bannerPopularity(supabase,merchantIds,now=Date.now()){
 const ids=[...new Set(merchantIds.filter(Boolean))].sort();
 if(!supabase||!ids.length)return new Map();
 let cache=caches.get(supabase);if(!cache){cache=new Map();caches.set(supabase,cache);}
 const key=ids.join(',');const old=cache.get(key);if(old&&old.until>now)return old.promise;
 const promise=(async()=>{
  const counts=new Map();let cursor=0;
  const from=new Date(now-30*86400000).toISOString(),to=new Date(now).toISOString();
  await Promise.all(Array.from({length:Math.min(4,ids.length)},async()=>{
   while(cursor<ids.length){const id=ids[cursor++];
    const result=await supabase.from('orders').select('id',{count:'exact',head:true}).eq('merchant_id',id).gte('created_at',from).lte('created_at',to).gt('amount',0);
    if(result.error)throw result.error;counts.set(id,Math.max(0,Number(result.count)||0));
   }
  }));
  const max=Math.max(0,...counts.values());
  return new Map([...counts].map(([id,count])=>[id,max?count/max:0]));
 })();
 // Keep the cache bounded if administrators repeatedly change the banner roster.
 if(cache.size>=10)cache.clear();
 cache.set(key,{until:now+TTL,promise});
 try{return await promise;}catch{
  // An analytics failure must never block ads; retry later, using fair rotation now.
  const fallback=Promise.resolve(new Map());cache.set(key,{until:now+60000,promise:fallback});return fallback;
 }
}
module.exports={bannerPopularity};
