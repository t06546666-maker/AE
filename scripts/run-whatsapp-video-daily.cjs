const fs=require('node:fs');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function run(){
  const dryRun=process.env.VIDEO_DRY_RUN!=='false';let attempts=0,skipped=0,polls=0,last;
  for(let step=0;step<1200;step++){
    const u=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);u.searchParams.set('audience','ae-whatsapp-video-daily');
    const identity=await fetch(u,{headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},signal:AbortSignal.timeout(15000)});if(!identity.ok)throw Error('Scheduler identity unavailable');const {value:token}=await identity.json();
    const r=await fetch('https://www.affiliateae.co.in/api/internal/whatsapp-video-daily',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({dryRun}),signal:AbortSignal.timeout(55000)});
    if(!r.ok)throw Error('Video queue endpoint returned '+r.status+'; job stopped without a blind retry');
    last=await r.json();polls++;
    if(['accepted','rejected'].includes(last.state))attempts++;
    if(['skipped_consent','skipped_before_send'].includes(last.state))skipped++;
    if(polls===1||attempts&&attempts%10===0)console.log(JSON.stringify({attempts,skipped,state:last.state,available:last.available,code:last.code}));
    if(dryRun||['paused','disabled','completed','quota_wait','waiting_for_eligibility','busy'].includes(last.state))break;
    if(attempts>=250)break;
    await wait(last.state==='waiting_for_status'?5000:1500);
  }
  const summary=(dryRun?'VIDEO QUEUE PREVIEW — no messages sent':'WHATSAPP VIDEO QUEUE')+'\n'+JSON.stringify({attempts,skipped,polls,result:last},null,2)+'\nMeta acceptance is not proof of phone delivery. No delivered/read or ambiguous message is resent.\n';
  console.log(summary);if(last?.state==='paused'&&(attempts>0||last.code))process.exitCode=1;if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
