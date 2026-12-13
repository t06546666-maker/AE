import {useManualCoupons,ManualCouponCards} from '../../components/ManualCoupons';
import {Navigate} from 'react-router-dom';
import {useCouponVisibility} from '../../hooks/useCouponVisibility';
import {Link} from 'react-router-dom';
import {ArrowLeft,Gift} from 'lucide-react';
import {useCustomerCoupon} from '../../hooks/useCustomerCoupon';
import {CouponScratchCard} from '../../components/CouponScratchCard';
import '../../components/shop-coupons.css';
export function CustomerCoupons({customerId}:{customerId:string}){
 const couponsVisible=useCouponVisibility();
 const manual=useManualCoupons(customerId);
 const {query,reveal}=useCustomerCoupon(customerId,couponsVisible),coupon=query.data?.coupon;
 if(!couponsVisible&&manual.isSuccess&&!manual.data.coupons.length)return <Navigate to="/customer/profile" replace/>;
 return <main className="ac-coupons ae-customer-coupons customer-modern-page bg-gray-50 min-h-screen text-gray-900 font-sans pb-[100px]"><header className="flex justify-between items-center px-5 py-4 bg-white sticky top-0 z-10 shadow-sm"><div className="flex items-center gap-4 text-gray-800"><Link to="/customer/profile" aria-label="Back to Profile"><ArrowLeft size={24}/></Link><h1 className="text-lg font-bold">My Coupons</h1></div><Gift size={20} className="text-gray-400"/></header><div className="px-5 pt-6 space-y-6">
  <ManualCouponCards coupons={manual.data?.coupons||[]}/>
  {manual.isPending&&<p>Loading coupons…</p>}{manual.isError&&<p role="alert">{manual.error.message}</p>}
  {couponsVisible&&(query.isPending?<p role="status">Loading coupons…</p>:query.isError?<div role="alert"><p>{query.error.message}</p><button className="button secondary" onClick={()=>void query.refetch()}>Retry</button></div>:!coupon?(manual.isSuccess&&!manual.data.coupons.length?<div className="ac-empty" role="status"><span className="ac-empty-gift"><Gift size={44}/></span><h2>No coupons yet</h2></div>:null):<CouponScratchCard coupon={coupon} pending={reveal.isPending} error={reveal.error?.message||''} onReveal={()=>reveal.mutate()}/>)}
 </div></main>;
}
