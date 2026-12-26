const crypto=require('node:crypto'),jwt=require('jsonwebtoken');
const ISSUER='https://token.actions.githubusercontent.com',AUDIENCE='ae-whatsapp-video-daily',REPOSITORY='t06546666-maker/AE';
let cache={until:0,keys:[]};
async function verifyVideoScheduler(token,fetcher=fetch){
  const decoded=jwt.decode(token,{complete:true});if(!decoded||decoded.header.alg!=='RS256'||typeof decoded.header.kid!=='string')throw Error('Untrusted scheduler');
  if(Date.now()>cache.until){const r=await fetcher(ISSUER+'/.well-known/jwks',{signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('Scheduler identity unavailable');cache={until:Date.now()+300000,keys:(await r.json()).keys||[]};}
  const key=cache.keys.find(k=>k.kid===decoded.header.kid&&k.kty==='RSA');if(!key)throw Error('Untrusted scheduler');
  const claims=jwt.verify(token,crypto.createPublicKey({key,format:'jwk'}),{algorithms:['RS256'],issuer:ISSUER,audience:AUDIENCE,maxAge:'10m'});
  if(claims.repository!==REPOSITORY||String(claims.repository_id)!=='1287086199'||claims.ref!=='refs/heads/main'||claims.workflow_ref!==REPOSITORY+'/.github/workflows/whatsapp-video-daily.yml@refs/heads/main'||claims.sub!=='repo:'+REPOSITORY+':ref:refs/heads/main'||!['schedule','workflow_dispatch'].includes(claims.event_name)||!/^\d+$/.test(String(claims.run_id)))throw Error('Untrusted scheduler');
  return claims;
}
function registerVideoDaily(app,{service,auth,adminRole,verify=verifyVideoScheduler}){
  app.post('/api/internal/whatsapp-video-daily',async(req,res)=>{res.set('Cache-Control','no-store');try{const c=await verify(String(req.headers.authorization||'').replace(/^Bearer /,''));if(typeof req.body?.dryRun!=='boolean')return res.status(400).json({error:'Specify preview or sending mode.'});res.json(await service.step({owner:'github:'+c.run_id+':'+(c.run_attempt||1),dryRun:req.body.dryRun}));}catch(e){console.warn('Video queue run unavailable:',e.name);res.status(['JsonWebTokenError','TokenExpiredError','NotBeforeError'].includes(e.name)||/scheduler/i.test(e.message)?401:503).json({error:'Video queue run unavailable; no automatic retry of unconfirmed messages.'});}});
  app.get('/api/admin/whatsapp-video-daily',auth,adminRole,async(_req,res)=>{res.set('Cache-Control','no-store');try{res.json(await service.status());}catch{res.status(503).json({error:'Video queue status unavailable.'});}});
}
module.exports={verifyVideoScheduler,registerVideoDaily};
