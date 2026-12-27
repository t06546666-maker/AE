const COLLECTION='ae_shop_reward_rules';
const error=(message,status=400)=>Object.assign(Error(message),{status});
function normalize(value) {
  if(value.checkoutConfirmationRequired!==undefined&&typeof value.checkoutConfirmationRequired!=='boolean')throw error('Choose checkout confirmation on or off.');
  for(const input of [value.pointsPer100,value.discountValue,(value.minimumBillAmount===undefined?10:value.minimumBillAmount)])if(input===null||typeof input==='boolean'||String(input).trim()==='')throw error('Enter valid shop reward settings.');
  const points=Number(value.pointsPer100),min=Number((value.minimumBillAmount===undefined?10:value.minimumBillAmount)),discount=Number(value.discountValue);
  if(!Number.isInteger(points)||points<1||points>100||!Number.isFinite(min)||min<1||min>10000000||Math.abs(min*100-Math.round(min*100))>.00001||!['none','percentage','flat'].includes(value.discountType)||!Number.isFinite(discount)||discount<0||discount>1000000||value.discountType==='percentage'&&discount>100||Math.abs(discount*100-Math.round(discount*100))>.00001)throw error('Enter valid shop reward settings.');
  return {pointsPer100:points,discountType:discount===0?'none':value.discountType,discountValue:value.discountType==='none'?0:discount,minimumBillAmount:min,...(value.checkoutConfirmationRequired===undefined?{}:{checkoutConfirmationRequired:value.checkoutConfirmationRequired})};
}
function fromMerchant(merchant,settings={}) {
  const type=merchant.redeem_discount_type==='flat'?'flat':'percentage';
  return normalize({pointsPer100:merchant.earn_points_per_100 ?? 10,discountType:type,discountValue:type==='flat'?(merchant.redeem_flat_amount ?? 50):(merchant.redeem_discount_per_100 ?? 5),minimumBillAmount:settings.minimumBillAmount ?? 10});
}
async function load({database,supabase,merchantId,settings,merchant}) {
  const db=await database();
  const [saved,counter]=await Promise.all([db.collection(COLLECTION).doc(merchantId).get(),settings===undefined?db.collection('ae_counter_settings').doc(merchantId).get():null]);
  const local=settings===undefined?(counter?.data()||{}):settings||{};
  if(saved.exists)return {...normalize(saved.data()),checkoutConfirmationRequired:saved.data().checkoutConfirmationRequired===true,enabled:local.enabled===true,ruleRevision:Number(saved.data().revision)||0};
  if(!merchant){const result=await supabase.from('active_merchants').select('id,earn_points_per_100,redeem_discount_per_100,redeem_discount_type,redeem_flat_amount').eq('id',merchantId).maybeSingle();if(result.error)throw error('Could not read the Merchant Reward Settings. Please retry.',503);if(!result.data)throw error('Shop unavailable.',404);merchant=result.data;}
  // Existing Merchant Reward Settings are the approved source for initial rules;
  // old, divergent counter-staff copies do not override the merchant's values.
  return {...fromMerchant(merchant,local),checkoutConfirmationRequired:false,enabled:local.enabled===true,ruleRevision:0};
}
async function save({database,supabase,merchantId,policy,actor,authorize,write}) {
  const next=normalize(policy),db=await database(),ref=db.collection(COLLECTION).doc(merchantId);
  const result=await db.runTransaction(async tx=>{
    const previous=await tx.get(ref);
    const context=authorize?await authorize(tx,db):null;
    const value={...next,checkoutConfirmationRequired:next.checkoutConfirmationRequired??(previous.data()?.checkoutConfirmationRequired===true),revision:(Number(previous.data()?.revision)||0)+1,updatedAt:Date.now(),updatedBy:actor.id||merchantId};
    tx.set(ref,value);tx.set(db.collection('ae_shop_reward_rule_audit').doc(),{merchantId,actorId:actor.id||merchantId,actorRole:actor.role||'merchant',previous:previous.data()||null,next:value,createdAt:Date.now()});if(write)write(tx,db,context,value);return value;
  });
  // Keep the old SQL fields readable for legacy integrations; all active AE
  // checkout APIs read the authoritative document above once it exists.
  try {const mirrored=await supabase.from('active_merchants').update({earn_points_per_100:next.pointsPer100,redeem_discount_per_100:next.discountType==='percentage'?next.discountValue:0,redeem_discount_type:next.discountType==='flat'?'flat':'percentage',redeem_flat_amount:next.discountType==='flat'?next.discountValue:0}).eq('id',merchantId);if(mirrored.error)console.warn('Legacy reward-rule mirror pending:',mirrored.error.code||'database');}
  catch {console.warn('Legacy reward-rule mirror pending.');}
  return result;
}
module.exports={COLLECTION,normalize,fromMerchant,load,save};
