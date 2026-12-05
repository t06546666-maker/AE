import {useCouponVisibility} from '../hooks/useCouponVisibility';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useLocation} from 'react-router-dom';
import {Gift,X} from 'lucide-react';
import {useCustomerCoupon} from '../hooks/useCustomerCoupon';
import {CouponScratchCard} from './CouponScratchCard';
export function CustomerCouponPopup({customerId,paused}:{customerId:string;paused:boolean}){
 const couponsVisible=useCouponVisibility();
 const location=useLocation(),onCouponPage=location.pathname==='/customer/coupons';
 const {query,reveal}=useCustomerCoupon(customerId,!onCouponPage&&couponsVisible),coupon=query.data?.coupon;
 const storageKey='ae_coupon_popup_seen_'+customerId;
 const [seen,setSeen]=useState(()=>{try{return localStorage.getItem(storageKey)||'';}catch{return '';}}),[open,setOpen]=useState(false);
 const dialog=useRef<HTMLElement>(null),identity=coupon?.issuedAt||coupon?.expiresAt||'';
 const visible=couponsVisible&&open&&!paused&&!onCouponPage&&!!coupon;
 function close(){setOpen(false);setSeen(identity);try{localStorage.setItem(storageKey,identity);}catch{/* The session still remembers dismissal. */}}
 useEffect(()=>{if(!couponsVisible||paused||onCouponPage||!coupon||coupon.revealed||coupon.status!=='available'||Date.parse(coupon.expiresAt)<=Date.now()||seen===identity)return;const timer=setTimeout(()=>setOpen(true),600);return()=>clearTimeout(timer);},[coupon,identity,seen,paused,onCouponPage,couponsVisible]);
 useEffect(()=>{if(!visible)return;const previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;document.body.style.overflow='hidden';dialog.current?.querySelector<HTMLButtonElement>('button')?.focus();return()=>{document.body.style.overflow=overflow;previous?.focus();};},[visible]);
 if(!visible||!coupon)return null;
 return createPortal(<div className="ae-coupon-popup-backdrop"><section ref={dialog} className="ae-coupon-popup" role="dialog" aria-modal="true" aria-labelledby="ae-coupon-popup-title" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();close();}if(event.key==='Tab'){const buttons=Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')||[]);const first=buttons[0],last=buttons[buttons.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}}}>
  <header><span className="ae-coupon-popup-gift"><Gift size={23}/></span><div><p>A LITTLE THANK YOU</p><h2 id="ae-coupon-popup-title">You’ve got a coupon!</h2></div><button type="button" aria-label="Close coupon popup" onClick={close}><X size={21}/></button></header>
  <CouponScratchCard coupon={coupon} pending={reveal.isPending} error={reveal.error?.message||''} onReveal={()=>reveal.mutate()}/>
  <button type="button" className="ae-coupon-popup-later" onClick={close}>{coupon.revealed?'Done':'Later — keep in My Coupons'}</button>
 </section></div>,document.body);
}
