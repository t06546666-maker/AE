const assert=require('node:assert/strict');
const {CAMPAIGN_ID,dayFor,readyAt,pushMessage,runCompetition}=require('../backend/competition-reminders.cjs');
function database(){
 const rows=new Map();
 function doc(key){return {get:async()=>({exists:rows.has(key),data:()=>rows.get(key)}),set:async(v,o)=>rows.set(key,o?.merge?{...rows.get(key),...v}:v),create:async v=>{if(rows.has(key))throw Object.assign(Error('exists'),{code:6});rows.set(key,v);},collection:n=>collection(key+'/'+n)};}
 function collection(key){return {doc:id=>doc(key+'/'+id),where(field,op,value){return {...this,get:async()=>({docs:[...rows].filter(([k,v])=>k.startsWith(key+'/')&&!k.slice(key.length+1).includes('/')&&v[field]===value).map(([k,v])=>({id:k.split('/').at(-1),data:()=>v}))})};}};}
 return {rows,collection,runTransaction:async fn=>fn({get:r=>r.get(),set:(r,...v)=>r.set(...v)})};
}
async function main(){
 const config={enabled:true,startDate:'2026-12-21',startDay:4,days:Array.from({length:20},(_,i)=>({day:4+i,date:new Date(Date.UTC(2026,11,21+i)).toISOString().slice(0,10),title:'Day '+(4+i),body:'Reminder',imageUrl:'https://storage.googleapis.com/ae-app-media-storage-2026/announcements/day-'+(4+i)+'.webp'}))};
 assert.equal(dayFor(config,new Date('2026-12-20T18:29:59Z')),null);
 assert.equal(dayFor(config,new Date('2026-12-20T18:30:00Z')).day,4);
 assert.equal(dayFor(config,new Date('2027-01-09T18:29:59Z')).day,23);
 assert.equal(dayFor(config,new Date('2027-01-09T18:30:00Z')),null);
 assert.equal(readyAt({completed:false,finished_at:'2026-12-22T03:30:00Z'}),null);
 assert.equal(readyAt({completed:true,finished_at:'2026-12-22T03:42:00Z'}),Date.parse('2026-12-22T03:47:00Z'));
 const db=database(),prefix='ae_competition_reminder_campaigns/'+CAMPAIGN_ID;
 db.rows.set(prefix,config);db.rows.set('ae_counter_staff/staff',{enabled:true,push_token:'staff-token'});db.rows.set('ae_counter_staff/disabled',{enabled:false,push_token:'not-sent'});
 const profiles=[{id:'merchant',role:'merchant',push_token:'merchant-token'},{id:'off',role:'merchant',push_token:'off-token',push_enabled:false},{id:'duplicate',role:'merchant',push_token:'staff-token'},{id:'customer',role:'customer',push_token:'customer-token'}];
 const supabase={from(){let role;return{select(){return this},eq(k,v){role=v;return this},order(){return this},limit(){return this},then(resolve){return Promise.resolve({data:profiles.filter(p=>p.role===role)}).then(resolve)}}}};
 let instant=new Date('2026-12-21T07:00:00Z');const sent=[];
 const deps={db,supabase,getTarget:async(id,p)=>p,messaging:{send:async m=>sent.push(m)},now:()=>instant};
 assert.equal((await runCompetition(deps)).status,'first_day_manual_only');assert.equal(sent.length,0);
 const first=await runCompetition({...deps,immediate:true});assert.equal(first.counts.accepted,2);assert.equal(first.counts.counterStaff,1);assert.equal(first.counts.merchants,3);assert.equal(first.counts.disabled,1);assert.equal(first.counts.duplicate,1);assert(!sent.some(m=>m.token==='customer-token'||m.token==='off-token'||m.token==='not-sent'));
 assert.equal((await runCompetition({...deps,immediate:true})).status,'completed');assert.equal(sent.length,2);
 instant=new Date('2026-12-22T03:46:59Z');db.rows.set('ae_merchant_daily_reminder_runs/2026-12-22-morning',{completed:true,finished_at:'2026-12-22T03:42:00Z'});
 assert.equal((await runCompetition(deps)).status,'waiting_for_morning_plus_five_minutes');assert.equal(sent.length,2);
 instant=new Date('2026-12-22T03:47:00Z');assert.equal((await runCompetition(deps)).day,5);assert(sent.at(-1).notification.imageUrl.endsWith('day-5.webp'));assert.equal(sent.length,4);
 const staffMessage=pushMessage({role:'counter_staff'},config.days[1],'test');assert(staffMessage.data.url.startsWith('/counter?viewImage='));assert.equal(staffMessage.data.type,'announcement');
 config.enabled=false;assert.equal((await runCompetition(deps)).status,'disabled');assert.equal(sent.length,4);
 console.log('PASS: merchant/staff-only audience, disabled staff and push opt-outs, shared-device dedupe, first-day manual guard, no repeat sends, exact five-minute eligibility after actual morning completion, next-day poster and campaign end. No real sends.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
