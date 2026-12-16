const defaults=['Chittur 1','Chittur 2','Chittur 3','Thathamangalam 1','Thathamangalam 2','Thathamangalam 3'].map(name=>({name,location:name.replace(/ \d+$/,''),from:'',to:'',active:true}));
const CONFIG_FILE='merchant-route-catalog.json';
async function catalog(db){
 const r=await db.storage.from('app-config').download(CONFIG_FILE);
 if(!r.error)return JSON.parse(await r.data.text());
 if(!['404','400'].includes(String(r.error.statusCode))&&!/not found/i.test(r.error.message||''))throw r.error;
 return {locations:['Chittur','Thathamangalam'],routes:defaults};
}
async function saveCatalog(db,value){const r=await db.storage.from('app-config').upload(CONFIG_FILE,Buffer.from(JSON.stringify(value)),{contentType:'application/json',cacheControl:'0',upsert:true});if(r.error)throw r.error;}
async function validRoute(db,name){return (await catalog(db)).routes.some(r=>r.name===name&&r.active!==false);}
function register(app,{db,auth,admin}){
app.get('/api/merchant-routes',auth,async(req,res)=>{try{const c=await catalog(db);res.set('Cache-Control','no-store');res.json(req.auth.profile.role==='admin'?c:{...c,routes:c.routes.filter(r=>r.active!==false)});}catch{res.status(503).json({error:'Locations and routes are unavailable. Please retry.'});}});
app.put('/api/admin/merchant-routes',auth,admin,async(req,res)=>{try{const c=req.body;if(!Array.isArray(c.locations)||!Array.isArray(c.routes)||c.locations.length>300||c.routes.length>2000)return res.status(400).json({error:'Invalid route list.'});const clean=v=>String(v||'').trim();const locations=[...new Set(c.locations.map(clean))];if(locations.some(v=>!v||v.length>80))return res.status(400).json({error:'Enter valid location names.'});const routes=c.routes.map(r=>({name:clean(r.name),location:clean(r.location),from:clean(r.from),to:clean(r.to),active:r.active!==false}));if(new Set(routes.map(r=>r.name)).size!==routes.length||routes.some(r=>!r.name||r.name.length>80||!locations.includes(r.location)||r.from.length>160||r.to.length>160))return res.status(400).json({error:'Each route needs a unique name and a valid location.'});const old=await catalog(db);if(old.routes.some(r=>!routes.some(n=>n.name===r.name)))return res.status(400).json({error:'Pause existing routes instead of deleting or renaming them.'});await saveCatalog(db,{locations,routes});res.json({success:true});}catch{res.status(503).json({error:'Could not save locations and routes.'});}});
}
module.exports={register,validRoute,catalog};

