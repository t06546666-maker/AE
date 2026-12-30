// This one explicitly requested live test merchant is private in discovery only.
// Its confirmed purchases and rewards use the ordinary production ledger.
const LIVE_PUC_TEST_ID='7e174a2a-4966-4ab8-9d14-5704e426a100';
// Dedicated Apple review shop: do not advertise a demonstration business.
const APPLE_REVIEW_MERCHANT_ID='ae320005-0000-4000-8000-000000000001';
const hiddenIds=[LIVE_PUC_TEST_ID,APPLE_REVIEW_MERCHANT_ID];
const isHiddenLiveMerchant=id=>hiddenIds.includes(id);
const excludeHiddenLiveMerchant=(query,column='id')=>hiddenIds.reduce((q,id)=>q.neq(column,id),query);
module.exports={LIVE_PUC_TEST_ID,isHiddenLiveMerchant,excludeHiddenLiveMerchant};
