const assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync('server.js','utf8'),code=source.slice(source.indexOf('async function runMerchantCheckout('),source.indexOf('async function performMerchantCheckout('));
let performed=0,read=0,released=0;
const current={pointsPer100:10,discountType:'percentage',discountValue:5,minimumBillAmount:100};
const run=new Function('deps',`const {require,cleanText,checkoutBillDatabase,supabaseAdmin,performMerchantCheckout}=deps;${code};return runMerchantCheckout;`)({require:name=>name.includes('shop-reward-rules')?{normalize:p=>p,load:async()=>current}:{read:async({merchantId,customerCode})=>{read++;if(merchantId!=='m'||customerCode!=='C001')throw Object.assign(Error('Not owned'),{status:404});return{policy:{...current,pointsPer100:20}}},release:async()=>{released++;}},cleanText:v=>v||'',checkoutBillDatabase:()=>{},supabaseAdmin:{},performMerchantCheckout:async(req,res)=>{performed++;res.json({policy:req.frozenCheckoutPolicy})}});
async function call(body={},internal){const res={code:200,status(v){this.code=v;return this},json(v){this.body=v;return this}};await run({auth:{profile:{merchant_id:'m'}},body:{customerCode:'C001',rewardPercentage:10,pointsToRedeem:100,discountType:'percentage',discountValue:5,...body},...(internal?{checkoutRulesSnapshot:internal}:{})},res);return res;}
(async()=>{
 assert.equal((await call()).code,200);assert.equal(performed,1);
 assert.equal((await call({rewardPercentage:99})).code,409);assert.equal((await call({discountValue:20})).code,409);assert.equal((await call({checkoutRulesSnapshot:{...current,pointsPer100:99},rewardPercentage:99})).code,409);assert.equal(performed,1,'Body overrides never reach purchase');
 assert.equal((await call({ruleLockId:'valid',rewardPercentage:20})).body.policy.pointsPer100,20,'Old saved rules are retained');assert.equal(read,1);
 assert.equal((await call({ruleLockId:'valid',rewardPercentage:20,customerCode:'other'})).code,404);
 assert.equal((await call({rewardPercentage:30},{...current,pointsPer100:30})).body.policy.pointsPer100,30,'Only trusted internal receipt code can supply a snapshot');
 assert.equal(released,0);console.log('PASS: checkout enforces saved Merchant rules, ignores forged body snapshots and honours owned, frozen rules.');
})().catch(e=>{console.error(e);process.exitCode=1;});
