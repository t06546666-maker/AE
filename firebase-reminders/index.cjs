const {onSchedule}=require('firebase-functions/v2/scheduler');
const {GoogleAuth}=require('google-auth-library');
const endpoint='https://www.affiliateae.co.in/api/internal/firebase-customer-reminders';
async function run(slot){
 const client=await new GoogleAuth().getIdTokenClient(endpoint);
 let after=null, pages=0;
 do {
  const response=await client.request({url:endpoint,method:'POST',data:{slot,after},timeout:65000});
  const result=response.data;
  console.log(JSON.stringify({slot,date:result.date,counts:result.counts}));
  after=result.nextCursor;
  if(++pages>1000)throw Error('Reminder page limit exceeded');
 }while(after);
}
const options={region:'asia-south1',timeZone:'Asia/Kolkata',timeoutSeconds:540,memory:'256MiB',maxInstances:1,retryCount:2};
exports.customerMorning=onSchedule({...options,schedule:'0 10 * * *'},()=>run('morning'));
exports.customerEvening=onSchedule({...options,schedule:'0 17 * * *'},()=>run('evening'));
// Poll once a minute; the backend sends only the approved day's poster and only
// after the merchant morning run has completed plus five minutes.
exports.competitionReminder=onSchedule({...options,schedule:'* 9-21 * * *',timeoutSeconds:180,retryCount:0},async()=>{
 const date=new Date(Date.now()+330*60000).toISOString().slice(0,10);
 if(date<'2026-12-22'||date>'2027-01-09')return;
 const url='https://www.affiliateae.co.in/api/internal/competition-reminders';
 const client=await new GoogleAuth().getIdTokenClient(url);
 const response=await client.request({url,method:'POST',data:{},timeout:150000});
 console.log(JSON.stringify({kind:'competition',...response.data}));
});
