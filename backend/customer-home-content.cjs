const crypto = require('crypto');
const { uploadFileToCloudStorage, deleteFileFromCloudStorage } = require('./cloud-storage.cjs');

const SETTINGS_KEY = 'customer_home_content';
const CONFIG_BUCKET='app-config';
const CONFIG_FILE='customer-home-content.json';
const contentCache=new WeakMap();
const cacheVersion=new WeakMap();

function cleanContent(input) {
  const value = input && typeof input === 'object' ? input : {};
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    ...(Array.isArray(value.carouselIds)?{carouselIds:[...new Set(value.carouselIds.filter(id=>typeof id==='string'&&id.length<100))].slice(0,40)}:{}),
    ...Object.fromEntries(['carouselWebIds','carouselAppIds'].filter(key=>Array.isArray(value[key])).map(key=>[key,[...new Set(value[key].filter(id=>typeof id==='string'&&id.length<100))].slice(0,40)])),
    carouselWebOverrides:Object.fromEntries(Object.entries(value.carouselWebOverrides&&typeof value.carouselWebOverrides==='object'?value.carouselWebOverrides:{}).slice(0,40).filter(([id])=>id.length<100&&!['__proto__','constructor','prototype'].includes(id)).map(([id,item])=>[id,{
      ...(typeof item?.imageUrl==='string'&&/^https:\/\//.test(item.imageUrl)?{imageUrl:item.imageUrl.slice(0,1000)}:{}),
      ...(typeof item?.title==='string'?{title:item.title.slice(0,180)}:{}),
      ...(typeof item?.subtitle==='string'?{subtitle:item.subtitle.slice(0,300)}:{}),
    }])),
    featuredWebImages:Object.fromEntries(Object.entries(value.featuredWebImages&&typeof value.featuredWebImages==='object'?value.featuredWebImages:{}).filter(([id,url])=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)&&typeof url==='string'&&/^https:\/\//.test(url)).slice(0,80).map(([id,url])=>[id,url.slice(0,1000)])),
    shopCardWebImages:Object.fromEntries(Object.entries(value.shopCardWebImages&&typeof value.shopCardWebImages==='object'?value.shopCardWebImages:{}).filter(([id,url])=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)&&typeof url==='string'&&/^https:\/\//.test(url)).slice(0,80).map(([id,url])=>[id,url.slice(0,1000)])),
    carouselHeight: Math.min(640,Math.max(220,Number(value.carouselHeight)||420)),
    sections: Array.isArray(value.sections) ? [...new Map(value.sections.filter(item=>item&&['best','trending','image','nearby','categories','favourites'].includes(item.id)).map(item=>[item.id,{
      id:item.id,visible:item.visible!==false,
      offerIds:Array.isArray(item.offerIds)?[...new Set(item.offerIds.filter(id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))].slice(0,item.id==='best'?5:40):[],
      images:Array.isArray(item.images)?item.images.filter(image=>image&&/^https:\/\//.test(String(image.url||''))).slice(0,20).map(image=>({id:String(image.id||crypto.randomUUID()).slice(0,100),url:String(image.url).slice(0,1000),alt:String(image.alt||'').slice(0,180),...(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(image.offerId||'')?{offerId:image.offerId}:{})})):[],
    }])).values()] : [],
    banners: Array.isArray(value.banners) ? value.banners.slice(0, 40).map((item) => ({
      id: String(item.id || crypto.randomUUID()),
      title: String(item.title || '').slice(0, 180),
      subtitle: String(item.subtitle || '').slice(0, 300),
      titleMl: String(item.titleMl || '').slice(0, 180),
      subtitleMl: String(item.subtitleMl || '').slice(0, 300),
      imageUrl: String(item.imageUrl || '').slice(0, 1000),
      order: Number.isFinite(Number(item.order)) ? Number(item.order) : 0,
      active: item.active !== false,
      link: String(item.link || '').slice(0, 500),
    })) : [],
    pageText: value.pageText && typeof value.pageText === 'object' ? value.pageText : {},
  };
}

function registerCustomerHomeContent(app, { auth, adminRole, supabase, uploadMiddleware }) {
  const readContent=()=>readStoredContent(supabase);

  app.get('/api/customer/home-content', async (req, res) => {
    try {
      const content = await readContent();
      const rotated=await require('./home-ad-rotation.cjs').rotatedAppContent(content,supabase,req.query);
      res.set('Cache-Control','private, no-store');
      res.json({ success: true, content:rotated });
    } catch (error) {
      console.error('Customer home content read failed:', error);
      res.status(500).json({ success: false, error: 'Unable to load customer home content' });
    }
  });

  app.get('/api/admin/customer-home-content', auth, adminRole, async (_req, res) => {
    try { res.json({ success: true, content: await readContent() }); }
    catch (error) { res.status(500).json({ success: false, error: error.message }); }
  });

  app.put('/api/admin/customer-home-content', auth, adminRole, async (req, res) => {
    try {
      const content = cleanContent(req.body);
      const { error } = await supabase.storage.from(CONFIG_BUCKET).upload(CONFIG_FILE,Buffer.from(JSON.stringify(content)),{contentType:'application/json',cacheControl:'0',upsert:true});
      if (error) return res.status(400).json({ success: false, error: error.message });
      cacheVersion.set(supabase,(cacheVersion.get(supabase)||0)+1);
      contentCache.set(supabase,{value:content,expires:Date.now()+30000});
      res.json({ success: true, content });
    } catch (error) { res.status(400).json({ success: false, error: error.message }); }
  });

  app.post('/api/admin/customer-home-content/assets', auth, adminRole, uploadMiddleware, async (req, res) => {
    try {
      if (!req.file?.buffer) return res.status(400).json({ success: false, error: 'Image file is required' });
      if (!String(req.file.mimetype || '').startsWith('image/')) return res.status(400).json({ success: false, error: 'Only image files are allowed' });
      if (req.file.size > 8 * 1024 * 1024) return res.status(413).json({ success: false, error: 'Image must be 8 MB or smaller' });
      req.file = await require('./shop-image-compression.cjs').optimizeShopUpload(req.file);
      const ext = req.file.mimetype === 'image/webp' ? 'webp' : req.file.mimetype === 'image/png' ? 'png' : 'jpg';
      const path = `customer-home/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
      const url = await uploadFileToCloudStorage(path, req.file.buffer, req.file.mimetype);
      res.json({ success: true, url, storagePath: path });
    } catch (error) { console.error('Customer home asset upload failed:', error); res.status(500).json({ success: false, error: error.message }); }
  });

  app.delete('/api/admin/customer-home-content/assets', auth, adminRole, async (req, res) => {
    try { await deleteFileFromCloudStorage(req.body?.url || req.body?.storagePath || ''); res.json({ success: true }); }
    catch (error) { res.status(500).json({ success: false, error: error.message }); }
  });
}

async function readStoredContent(supabase){
 const cached=contentCache.get(supabase);
 if(cached?.value&&cached.expires>Date.now())return cached.value;
 if(cached?.pending)return cached.pending;
 const version=cacheVersion.get(supabase)||0;
 const pending=readContentUncached(supabase).then(value=>{if((cacheVersion.get(supabase)||0)===version)contentCache.set(supabase,{value,expires:Date.now()+30000});return value;}).catch(error=>{if(contentCache.get(supabase)?.pending===pending)contentCache.delete(supabase);throw error;});
 contentCache.set(supabase,{pending});
 return pending;
}
async function readContentUncached(supabase){
 const stored=await supabase.storage.from(CONFIG_BUCKET).download(CONFIG_FILE);
 if(!stored.error&&stored.data){return cleanContent(JSON.parse(await stored.data.text()));}
 if(stored.error&&String(stored.error.statusCode)!=='404'&&!/not.?found/i.test(stored.error.message||''))throw stored.error;
 const {data,error}=await supabase.from('app_settings').select('value').eq('key',SETTINGS_KEY).maybeSingle();
 if(error)throw error;
 try{return cleanContent(typeof data?.value==='string'?JSON.parse(data.value):{});}catch{return cleanContent({});}
}
async function homeFeaturedOfferIds(supabase){
 const value=await readStoredContent(supabase);
 return [...new Set(value.sections.filter(row=>row.visible&&['best','trending'].includes(row.id)).flatMap(row=>[...row.offerIds,...row.images.map(image=>image.offerId).filter(Boolean)]))];
}
module.exports = { registerCustomerHomeContent, SETTINGS_KEY, CONFIG_BUCKET, CONFIG_FILE, cleanContent, homeFeaturedOfferIds, readStoredContent };
