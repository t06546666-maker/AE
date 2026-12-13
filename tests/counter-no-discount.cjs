const assert=require('node:assert/strict');const {policy,quote}=require('../backend/counter-staff.cjs');
const p=policy({enabled:true,pointsPer100:10,discountType:'none',discountValue:50,minimumBillAmount:500});
assert.equal(p.discountValue,0);
for(const action of ['earn','combined']){const result=quote(500,action,p,()=>{throw Error('Discount calculator must not run');},()=>50);assert.equal(result.discountAmount,0);assert.equal(result.pointsToRedeem,0);assert.equal(result.payable,500);assert.equal(result.pointsToEarn,50);}
console.log('PASS: no-discount rules give points without a discount or points redemption for either checkout action');
