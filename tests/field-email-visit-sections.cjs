const assert=require('node:assert/strict');
const {reportMessage}=require('../backend/field-daily-email.cjs');
async function main(){
 const base={visit_date:'2026-12-21',route_name:'Chittur 1',created_at:'2026-12-21T05:00:00Z',updated_at:'2026-12-21T05:00:00Z'};
 const shops=[{...base,name:'First sample',visit_type:'first'},...Array.from({length:25},(_,i)=>({...base,name:'Repeat sample '+i,visit_type:'repeat'})),{...base,name:'Unknown sample',visit_type:''}];
 const report={date:'2026-12-21',managerName:'Example',shops,checkIns:[{check_in_at:'2026-12-21T06:00:00Z',merchants:{name:'Onboarded <sample>',route_name:'Puthunagaram 2'}}],summary:{onboarded:0,interested:0,follow_up:0,offers_collected:0}};
 const message=await reportMessage(report,false);
 for(const title of ['First visits (1)','Other shop revisits (25)','Onboarded shop revisits (1)','Visit type not recorded (1)']){assert(message.text.includes(title));assert(message.html.includes(title));}
 for(const row of shops){assert(message.text.includes(row.name));assert(message.html.includes(row.name));}
 assert(message.text.includes('Repeat sample 24'),'Every revisit appears in the email, not only the first twenty');
 assert(message.text.includes('Onboarded <sample>'));assert(message.html.includes('Onboarded &lt;sample&gt;'));assert(!message.html.includes('Onboarded <sample>'));
 assert(message.text.includes('Visit date: 2026-12-21'));assert(message.text.includes('Total recorded activities: 28'));assert(message.text.includes('ordinary edits do not add visits'));
 const empty=await reportMessage({...report,shops:[],checkIns:[]},false);assert(empty.text.includes('Other shop revisits (0)'));assert(empty.html.includes('No visits recorded.'));
 console.log('PASS: separate first/revisit/onboarded sections, every shop name and date in text/HTML, full lists beyond twenty, safe escaping, preserved summary and empty-day reporting. No emails sent.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
