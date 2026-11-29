const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const compiled=ts.transpileModule(fs.readFileSync('src/homeBannerSelection.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const target={exports:{}};new Function('exports','module',compiled)(target.exports,target);
const {orderSessionBanners:order}=target.exports;
const ads=[{id:'far',distance:50},{id:'near-a',distance:2},{id:'near-b',distance:8},{id:'unknown',distance:null}];
for(let seed=0;seed<100;seed++){
 const ranked=order(ads,true,seed);
 assert.ok(['near-a','near-b'].includes(ranked[0].id));
 assert.deepEqual(new Set(ranked.slice(0,2).map(b=>b.id)),new Set(['near-a','near-b']));
 assert.deepEqual(order(ads,true,seed),order([...ads].reverse(),true,seed),'refresh order must stay stable');
 assert.equal(ranked.length,ads.length);
}
assert.equal(new Set(Array.from({length:100},(_,seed)=>order(ads,true,seed)[0].id)).size,2,'fresh sessions rotate the starting nearby shop');
const remote=[{id:'a',distance:25},{id:'b',distance:28},{id:'c',distance:40}];
assert.ok(['a','b'].includes(order(remote,true,10)[0].id));
assert.equal(order([{id:'unknown',distance:null},{id:'far',distance:50}],true,1)[0].id,'far');
assert.equal(order(ads,false,5).length,4);
assert.deepEqual(order([],true),[]);
assert.deepEqual(ads.map(b=>b.id),['far','near-a','near-b','unknown'],'input is not mutated');
console.log('PASS: nearby random selection, fresh-session variation, stable refresh order, unknown location, remote fallback and unchanged source ads');
