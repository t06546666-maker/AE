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
const mixed=[{id:'new-shop',distance:1,popularityScore:0},{id:'busy-shop',distance:3,popularityScore:.5},{id:'distant-busy',distance:90,popularityScore:1}];
const rank=(id,seed)=>{let h=seed>>>0;for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),16777619)>>>0;h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;return h>>>0;};
let popularStarts=0,newStarts=0;
for(let seed=0;seed<10000;seed++){
 const first=order(mixed,true,seed)[0];
 assert.notEqual(first.id,'distant-busy');
 if(rank('popular-start',seed)/0x100000000<.3){popularStarts++;assert.equal(first.id,'busy-shop');}
 if(first.id==='new-shop')newStarts++;
 assert.deepEqual(order(mixed,true,seed),order([...mixed].reverse(),true,seed));
}
assert.ok(popularStarts>2800&&popularStarts<3200,'approximately 30% popular starts');
assert.ok(newStarts>2500,'new shops keep fair random exposure');
console.log('PASS: nearby random selection, fresh-session variation, stable refresh order, unknown location, remote fallback and unchanged source ads');
