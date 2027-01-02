const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {registerDigitalMarketing}=require('../backend/digital-marketing.cjs');
(async()=>{
 const routes=new Map();const app=Object.fromEntries(['get','post','patch','delete'].map(method=>[method,(url,...h)=>routes.set(method+url,h.at(-1))]));
 const saved={createdByUid:'sales-1',referenceImageUrl:''};
 registerDigitalMarketing(app,{auth(){},database:async()=>({collection:()=>({doc:()=>({get:async()=>({exists:true,data:()=>saved}),update:async data=>Object.assign(saved,data)})})})});
 const response=()=>({code:200,status(c){this.code=c;return this},json(body){this.body=body;return this}});
 const handler=routes.get('patch/api/digital-marketing/requests/:id/reference');
 for(const [actor,url,code] of [['other','https://example.com/photo.jpg',403],['sales-1','blob:unsaved',400],['sales-1','https://example.com/photo.jpg',200]]){
  const res=response();await handler({params:{id:'brief-1'},auth:{user:{id:actor},profile:{role:'field_manager'}},body:{referenceImageUrl:url}},res);assert.equal(res.code,code);
 }
 assert.equal(saved.referenceImageUrl,'https://example.com/photo.jpg');
 let calls=[];const exports={};
 const code=ts.transpileModule(fs.readFileSync('src/utils/dmUpload.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports,require:()=>({apiFetch:async(path,init)=>{calls.push({path,body:init?.body});return {signedUrl:'https://storage/upload',publicUrl:'https://storage/photo.jpg',mimeType:'image/jpeg'};}}),fetch:async(url,init)=>{calls.push({url,method:init?.method});return {ok:true,status:200};},File};
 vm.runInNewContext(code,context);
 await exports.uploadDigitalMarketingMedia(new File(['photo'],'camera.jpg',{type:''}));
 assert.equal(JSON.parse(calls[0].body).mimeType,'image/jpeg');assert.equal(calls.at(-1).method,'HEAD');
 await assert.rejects(exports.uploadDigitalMarketingMedia(new File([],'empty.jpg',{type:'image/jpeg'})),/empty/);
 assert.equal(exports.isVideoUrl('https://storage/file.mp4'),true);
 console.log('PASS: original author attachment repair, cross-user isolation, unsaved URL rejection, Android missing MIME type, readable photo confirmation and empty-file rejection');
})().catch(e=>{console.error(e);process.exitCode=1});
