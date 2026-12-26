const crypto=require('node:crypto'),rules=require('./shop-reward-rules.cjs');
const error=(message,status=409)=>Object.assign(Error(message),{status});
const key=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const COLLECTION='ae_checkout_rule_locks';
async function read({database,id,merchantId,customerCode}) {
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))throw error('Scan the customer again to start a valid checkout.',400);
  const db=await database(),ref=db.collection(COLLECTION).doc(id),doc=await ref.get(),row=doc.data();
  if(!doc.exists||row.merchantId!==merchantId||row.customerCode!==customerCode)throw error('Checkout rules do not belong to this customer and shop.',404);
  if(!row.operationKey&&row.expiresAt<=Date.now())throw error('Checkout rules expired. Scan the customer again.');
  return {...row,id,policy:rules.normalize(row.policy)};
}
async function bind({database,id,merchantId,customerCode,operationKey,context}) {
  if(!operationKey)throw error('A checkout reference is required.',400);
  const db=await database(),ref=db.collection(COLLECTION).doc(id),signature=key(context);
  await db.runTransaction(async tx=>{const doc=await tx.get(ref),row=doc.data();if(!doc.exists||row.merchantId!==merchantId||row.customerCode!==customerCode)throw error('Checkout rules not found.',404);if(row.operationKey){if(row.operationKey!==operationKey||row.signature!==signature)throw error('This checkout was already submitted with different details. Check the original transaction or scan again.');return;}if(row.expiresAt<=Date.now())throw error('Checkout rules expired. Scan again.');tx.update(ref,{operationKey,signature,boundAt:Date.now()});});
}
async function release({database,id,operationKey}) {
  const db=await database(),ref=db.collection(COLLECTION).doc(id);
  await db.runTransaction(async tx=>{const doc=await tx.get(ref);if(doc.data()?.operationKey===operationKey)tx.update(ref,{operationKey:null,signature:null,boundAt:null});});
}
function register(app,{auth,merchantRole,database,supabase}) {
  app.post('/api/merchant/checkout-rule-locks',auth,merchantRole,async(req,res)=>{
    res.set('Cache-Control','no-store');
    try {
      const merchantId=req.auth.profile.merchant_id,customerCode=String(req.body.customerCode||'').trim(),requestKey=req.body.requestKey;
      if(!customerCode||customerCode.length>100||typeof requestKey!=='string'||!/^[-a-zA-Z0-9]{20,80}$/.test(requestKey))throw error('Scan a valid customer before checkout.',400);
      const uuid=/^[a-f0-9-]{36}$/i.test(customerCode),customer=await supabase.from('customers').select('id').eq(uuid?'id':'customer_code',customerCode).maybeSingle();
      if(customer.error)throw error('Customer verification unavailable.',503);if(!customer.data)throw error('Customer not found.',404);
      const db=await database(),id=key([merchantId,requestKey]),ref=db.collection(COLLECTION).doc(id);
      let policy;
      if(req.body.shopRequestId){if(!/^[a-zA-Z0-9]{20}$/.test(req.body.shopRequestId))throw error('Invalid checkout request.',400);const pending=await db.collection('ae_shop_requests').doc(req.body.shopRequestId).get(),row=pending.data();if(!pending.exists||row.merchantId!==merchantId||row.customerCode!==customerCode||row.status!=='pending'||row.expiresAt<=Date.now()||row.customerAmountFlow)throw error('Checkout request changed. Refresh it.');if(row.policy)policy=rules.normalize(row.policy);}
      if(!policy)policy=await rules.load({database,supabase,merchantId});
      const value=await db.runTransaction(async tx=>{const old=await tx.get(ref);if(old.exists){const row=old.data();if(row.merchantId!==merchantId||row.customerCode!==customerCode||row.shopRequestId!==(req.body.shopRequestId||null))throw error('Checkout reference was already used.');if(!row.operationKey&&row.expiresAt<=Date.now())throw error('Checkout expired. Scan again.');return row;}const row={merchantId,customerCode,shopRequestId:req.body.shopRequestId||null,policy:rules.normalize(policy),createdAt:Date.now(),expiresAt:Date.now()+30*60000};tx.set(ref,row);return row;});
      res.json({id,policy:value.policy,expiresAt:value.expiresAt});
    }catch(e){res.status(e.status||503).json({error:e.status?e.message:'Checkout rules unavailable. Please retry.'});}
  });
}
module.exports={register,read,bind,release,COLLECTION};
