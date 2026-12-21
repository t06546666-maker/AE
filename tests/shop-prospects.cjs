const assert=require('node:assert/strict');
const {validateProspect,registerShopProspects}=require('../backend/shop-prospects.cjs');
const valid={name:'Test shop',address:'Test address',category:'Grocery',status:'interested',latitude:10.7,longitude:76.75,notes:'Follow up next week',follow_up_date:'2026-11-20'};
assert.equal(validateProspect(valid).status,'interested');
for(const patch of [{name:''},{address:''},{status:'bad'},{latitude:''},{latitude:91},{longitude:181},{follow_up_date:'2026-02-30'}])assert.throws(()=>validateProspect({...valid,...patch}));
const routes={};let reads=0,writes=0;
const records=[{id:'a',manager_id:'m1',manager_name:'First manager',created_at:'2026-11-12T20:00:00Z',updated_at:'2026-11-12T20:00:00Z',...valid},{id:'b',manager_id:'m2',manager_name:'Second manager',created_at:'2026-11-12T17:00:00Z',updated_at:'2026-11-12T17:00:00Z',...valid}];
let historyReads=0;
const database={
 collection(){
  let manager;
  const query={
   where(key,op,value){manager=value;return query;},
   async get(){reads++;return{docs:records.filter(row=>!manager||row.manager_id===manager).map(row=>({id:row.id,data:()=>row}))};},
   doc(id){return{
    id:id||'new',
    get:async()=>({exists:true,data:()=>records.find(row=>row.id===id)}),
    collection(){return{doc(){return{id:'event'};},orderBy(){historyReads++;throw Error('Unexpected history read');}};}
   };}
  };
  return query;
 },
 batch(){return{set(){writes++;},async commit(){}};},
 runTransaction:async fn=>fn({get:async()=>({exists:true,data:()=>records[0]}),set(){writes++;}})
};
registerShopProspects({get:(path,...handlers)=>routes['GET '+path]=handlers,post:(path,...handlers)=>routes['POST '+path]=handlers,put:(path,...handlers)=>routes['PUT '+path]=handlers},{auth(){},database:async()=>database,routeCatalog:async()=>({routes:[{name:'Chittur 1',location:'Chittur',from:'Hospital',to:'Post Office',active:true}]})});
function response(){return{code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;},set(key,value){this.headers??={};this.headers[key]=value;return this;},send(body){this.body=body;return this;}};}
function request(role='field_manager',id='m1'){return{auth:{profile:{role,id,full_name:'Manager'}},query:{},params:{id:'a'},body:valid};}
(async()=>{
 const list=routes['GET /api/shop-visit-tracking'].at(-1);
 let req=request(),res=response();req.query.managerId='m2';await list(req,res);assert.equal(res.body.visits.length,1);assert.equal(res.body.visits[0].manager_id,'m1');
 req=request('admin');req.query.managerId='m2';res=response();await list(req,res);assert.deepEqual(res.body.visits.map(row=>row.id),['b'],'Admin manager scope must exclude other managers');
 req=request('admin');req.query.from='2026-11-13';req.query.to='2026-11-13';res=response();await list(req,res);assert.equal(res.body.visits.length,1);assert.equal(res.body.visits[0].id,'a','Date filter must use IST midnight');assert.deepEqual(res.body.dailyCounts,[{date:'2026-11-13',visits:1,revisits:0,onboarded:0,interested:1,follow_up:1,offers_collected:0}]);assert.equal(res.body.summary.visits,1);
 req=request();req.params.id='b';res=response();await routes['GET /api/shop-visit-tracking/:id/history'].at(-1)(req,res);assert.equal(res.code,403);
 req=request('admin');res=response();await routes['POST /api/shop-visit-tracking'].at(-1)(req,res);assert.equal(res.code,403);
 req=request();req.body={...valid,latitude:''};res=response();await routes['POST /api/shop-visit-tracking'].at(-1)(req,res);assert.equal(res.code,400);
 req=request('field_manager','m2');res=response();await routes['PUT /api/shop-visit-tracking/:id'].at(-1)(req,res);assert.equal(res.code,403);
 req=request();req.body={...valid,updated_at:'old'};res=response();await routes['PUT /api/shop-visit-tracking/:id'].at(-1)(req,res);assert.equal(res.code,409);assert.equal(writes,0);assert.equal(historyReads,0);
 req=request();req.body={...valid,manager_id:'m2',created_at:'fake'};res=response();await routes['POST /api/shop-visit-tracking'].at(-1)(req,res);assert.equal(res.code,201);assert.equal(res.body.visit.manager_id,'m1');assert.notEqual(res.body.visit.created_at,'fake');assert.equal(writes,2,'Visit and audit history are written together');
 records.push(...Array.from({length:501},(_,i)=>({...records[0],id:'extra-'+i})));req=request('admin');req.query.managerId='m1';res=response();await list(req,res);assert.equal(res.body.visits.length,500);assert.equal(res.body.summary.visits,502);assert.equal(res.body.dailyCounts.reduce((n,d)=>n+d.visits,0),502,'Daily totals must include records beyond the displayed limit');
 records.push({...records[0],id:'search-old',name:'Little Oven',address:'Puthunagaram Signal',updated_at:'2020-01-01T00:00:00Z'});
 records.push({...records[1],id:'search-private',name:'Little Oven',address:'Puthunagaram Signal'});
 req=request();req.query={search:'  LITTLE   puthunagaram  ',managerId:'m2'};res=response();await list(req,res);
 assert.deepEqual(res.body.visits.map(row=>row.id),['search-old'],'Search must find older matches before the display limit without leaking another manager’s shops');
 assert.equal(res.body.summary.visits,1);assert.equal(res.body.total,1);
 req.query.search='no such shop';res=response();await list(req,res);assert.equal(res.body.total,0);
 req=request();req.query={export:'csv',search:'Little Oven'};res=response();await list(req,res);assert.equal(res.code,200);assert.match(res.headers['Content-Type'],/text\/csv/);assert.ok(res.body.includes('Little Oven'));assert.ok(!res.body.includes('Second manager'));
 req=request();req.body={...valid,route_name:'Chittur 1',main_location:'Chittur',route_from:'Forged'};res=response();await routes['POST /api/shop-visit-tracking'].at(-1)(req,res);assert.equal(res.code,201);assert.equal(res.body.visit.route_from,'Hospital');assert.equal(res.body.visit.route_to,'Post Office');
 req=request();req.body={...valid,route_name:'Unknown route'};res=response();const before=writes;await routes['POST /api/shop-visit-tracking'].at(-1)(req,res);assert.equal(res.code,400);assert.equal(writes,before);
 console.log('PASS: ownership, date filters, complete totals, search beyond display limit and private search results');
})().catch(error=>{console.error(error);process.exitCode=1;});
