const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),ts=require('typescript');
const load=(file,requireFn=()=>{})=>{const module={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('module','exports','require',code)(module,module.exports,requireFn);return module.exports;};
const {deliverAppUpdateSuccess}=load('src/appUpdateSuccess.ts');
async function run(){
 let shown=[],acks=[],active=true;const seen=new Set();let status={pending:true,build:'152'};
 const port={read:async()=>status,acknowledge:async b=>acks.push(b),isActive:()=>active,show:m=>shown.push(m)};
 const concurrent=await Promise.all([deliverAppUpdateSuccess(port,seen),deliverAppUpdateSuccess(port,seen)]);assert.equal(concurrent.filter(Boolean).length,1);assert.deepEqual(shown,['AE updated successfully']);assert.deepEqual(acks,['152']);assert.equal(await deliverAppUpdateSuccess(port,seen),false);
 status={pending:true,build:'153'};active=false;assert.equal(await deliverAppUpdateSuccess(port,seen),false);assert(!seen.has('153'));active=true;assert.equal(await deliverAppUpdateSuccess(port,seen),true);
 for(const bad of [null,{pending:false,build:'154'},{pending:'true',build:'154'},{pending:true,build:0},{pending:true,build:true},{pending:true,build:'NaN'},{pending:true,build:2100000001}]){status=bad;assert.equal(await deliverAppUpdateSuccess(port,new Set()),false);}
 assert.equal(await deliverAppUpdateSuccess({...port,read:async()=>{throw Error('missing native plugin');}},new Set()),false);
 const failedStorage=new Set();status={pending:true,build:'154'};assert.equal(await deliverAppUpdateSuccess({...port,acknowledge:async()=>{throw Error('unavailable');}},failedStorage),true);assert.equal(await deliverAppUpdateSuccess(port,failedStorage),false);
 // Run the real hook with controlled native status/lifecycle; no browser/server update may trigger it.
 function hook(platform,available,hidden=false){
  const effects=[],listeners=new Map(),messages=[];let reads=0,acknowledged=false;
  const native={getPendingUpdate:async()=>{reads++;return{pending:!acknowledged,build:'152'};},acknowledgeUpdate:async()=>{acknowledged=true;}};
  const document={hidden,addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name)=>listeners.delete(name)};
  const module={exports:{}};const code=ts.transpileModule(fs.readFileSync('src/useAppUpdateSuccess.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('module','exports','require','document',code)(module,module.exports,name=>name==='react'?{useEffect:fn=>effects.push(fn)}:name==='@capacitor/core'?{Capacitor:{getPlatform:()=>platform,isPluginAvailable:()=>available},registerPlugin:()=>native}:name==='./toast'?{useToast:()=>({showToast:m=>messages.push(m)})}:{deliverAppUpdateSuccess},document);
  return{start(ready=true){module.exports.useAppUpdateSuccess(ready);return effects.at(-1)();},document,listeners,messages,reads:()=>reads};
 }
 const browser=hook('web',true);browser.start();await new Promise(setImmediate);assert.equal(browser.reads(),0);
 const oldBuild=hook('android',false);oldBuild.start();await new Promise(setImmediate);assert.equal(oldBuild.reads(),0);
 const booting=hook('android',true);booting.start(false);await new Promise(setImmediate);assert.equal(booting.reads(),0);
 const installed=hook('android',true,true);const cleanup=installed.start();await new Promise(setImmediate);assert.equal(installed.reads(),0);installed.document.hidden=false;installed.listeners.get('visibilitychange')();await new Promise(setImmediate);assert.deepEqual(installed.messages,['AE updated successfully']);installed.listeners.get('visibilitychange')();await new Promise(setImmediate);assert.equal(installed.messages.length,1);cleanup();assert.equal(installed.listeners.size,0);
 const replayed=hook('android',true);const stop=replayed.start();stop();replayed.start();await new Promise(setImmediate);assert.equal(replayed.messages.length,1,'StrictMode cancellation cannot consume or duplicate the notice');
 console.log('PASS: one-time native update notice, resume/boot readiness, StrictMode replay, browser/old-build exclusion, validation and non-blocking storage/plugin failure');
 if(process.env.AE_TEST_JAVA_BIN){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ae-update-success-')),classes=path.join(dir,'classes');fs.mkdirSync(classes);
  const helper='android/app/src/main/java/com/affiliateae/app/AppUpdateState.java',test=path.join(dir,'AppUpdateStateTest.java');
  fs.writeFileSync(test,`package com.affiliateae.app; public class AppUpdateStateTest { static void check(boolean value){if(!value)throw new AssertionError();} public static void main(String[]args){check(!AppUpdateState.shouldNotify(100,100,152,0));check(AppUpdateState.shouldNotify(100,200,152,0));check(!AppUpdateState.shouldNotify(100,200,152,152));check(!AppUpdateState.shouldNotify(100,200,151,152));check(AppUpdateState.shouldNotify(100,300,153,152));check(!AppUpdateState.shouldNotify(0,200,152,0));check(AppUpdateState.acknowledge(152,152,0)==152);check(AppUpdateState.acknowledge(151,151,152)==152);try{AppUpdateState.acknowledge(152,153,0);throw new AssertionError();}catch(IllegalArgumentException expected){}System.out.println("PASS: Android fresh install vs real upgrade, persistent acknowledgement, downgrade and next-version behavior");}}`);
  const executable=name=>path.join(process.env.AE_TEST_JAVA_BIN,name+(process.platform==='win32'?'.exe':''));
  function command(file,args){const r=cp.spawnSync(file,args,{encoding:'utf8'});assert.equal(r.status,0,r.error?.message||r.stderr);if(r.stdout)process.stdout.write(r.stdout);}
  command(executable('javac'),['-d',classes,helper,test]);command(executable('java'),['-cp',classes,'com.affiliateae.app.AppUpdateStateTest']);
  if(process.env.AE_TEST_ANDROID_JAR&&process.env.AE_TEST_CAPACITOR_JAR){command(executable('javac'),['-cp',[process.env.AE_TEST_ANDROID_JAR,process.env.AE_TEST_CAPACITOR_JAR].join(path.delimiter),'-d',classes,helper,'android/app/src/main/java/com/affiliateae/app/AppUpdateStatusPlugin.java']);console.log('PASS: native plugin compiles against installed Android SDK and Capacitor');}
 }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
