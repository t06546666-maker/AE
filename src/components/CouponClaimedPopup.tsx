import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Gift,Sparkles} from 'lucide-react';
import {useManualCoupons} from './ManualCoupons';
import {useCustomerCoupon} from '../hooks/useCustomerCoupon';
import {useCouponVisibility} from '../hooks/useCouponVisibility';
import './coupon-claimed.css';
type Claimed={couponDiscount?:number;code:string;value:number;merchantName?:string;status:string};
export function CouponClaimedPopup({customerId,paused}:{customerId:string;paused:boolean}){
 const visible=useCouponVisibility(),manual=useManualCoupons(customerId),automatic=useCustomerCoupon(customerId,visible);
 const watched=useRef(new Set<string>()),queue=useRef<Claimed[]>([]),[claimed,setClaimed]=useState<Claimed|null>(null),dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  const rows:Claimed[]=[...(manual.data?.coupons||[])];const auto=automatic.query.data?.coupon;if(auto?.code)rows.push({...auto,code:auto.code});
  for(const row of rows){if(row.status==='available'||row.status==='processing')watched.current.add(row.code);if(row.status!=='redeemed'||!watched.current.has(row.code))continue;watched.current.delete(row.code);const key='ae_coupon_claimed_'+customerId+'_'+row.code;let seen=false;try{seen=localStorage.getItem(key)==='1';if(!seen)localStorage.setItem(key,'1');}catch{}if(!seen)queue.current.push({...row,value:row.couponDiscount??row.value});}
  if(!paused&&!claimed&&queue.current.length)setClaimed(queue.current.shift()!);
 },[manual.data,automatic.query.data,customerId,paused,claimed]);
 useEffect(()=>{if(!claimed||paused)return;const opener=document.activeElement as HTMLElement|null;dialog.current?.showModal();return()=>{dialog.current?.close();opener?.focus();};},[claimed,paused]);
 if(!claimed||paused)return null;
 return createPortal(<dialog ref={dialog} className="ae-coupon-claimed" aria-labelledby="coupon-claimed-title" onCancel={e=>{e.preventDefault();setClaimed(null);}}><div className="ae-claim-sparkles" aria-hidden="true">{Array.from({length:12},(_,i)=><span key={i} style={{'--i':i} as React.CSSProperties}>✦</span>)}<Gift size={52}/></div><h2 id="coupon-claimed-title">You claimed your coupon!</h2><p><Sparkles size={18}/> You saved ₹{claimed.value.toLocaleString('en-IN')}</p>{claimed.merchantName&&<p>at {claimed.merchantName}</p>}<button autoFocus className="button primary" onClick={()=>setClaimed(null)}>Done</button></dialog>,document.body);
}
