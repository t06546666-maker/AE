import {useState} from 'react';
import {CheckoutCoupon} from './CheckoutCoupon';
import {counterApi} from '../counterApi';
const ignore=()=>{};
type Request={id:string;revision:number;customerName:string;customerCode:string;amount:number;expiresAt:number;status:string;couponCode?:string;couponValue?:number;quote:{amount:number;discountAmount:number;couponDiscount?:number;payable:number;pointsToEarn:number;pointsToRedeem:number}};
export function CounterCoupon({request,busy,onReady,onChecking}:{request:Request;busy:boolean;onReady:(row:Request)=>void;onChecking:(value:boolean)=>void}){
 const [error,setError]=useState('');
 if(request.quote.couponDiscount!==undefined)return <p role="status">Coupon applied: −₹{request.quote.couponDiscount.toFixed(2)}</p>;
 return <>{error&&<p role="alert">{error}</p>}<CheckoutCoupon key={request.revision} customerCode={request.customerCode} bill={request.amount} regularDiscount={request.quote.discountAmount} busy={busy} onChange={ignore} onChecking={onChecking} verifyCode={async code=>{const result=await counterApi<{request:Request;value:number}>('/api/counter/requests/'+request.id+'/coupon',{method:'POST',body:JSON.stringify({code,revision:request.revision})});onReady(result.request);return result;}}/>{request.couponCode&&<p role="status">Coupon applied: −₹{Math.min(request.couponValue||0,request.quote.payable).toFixed(2)}</p>}{request.couponCode&&<button type="button" className="button secondary" disabled={busy} onClick={async()=>{onChecking(true);setError('');try{const r=await counterApi<{request:Request}>('/api/counter/requests/'+request.id+'/coupon',{method:'POST',body:JSON.stringify({code:null,revision:request.revision})});onReady(r.request);}catch(e){setError(e instanceof Error?e.message:'Could not remove coupon.');}finally{onChecking(false);}}}>Remove coupon</button>}</>;
}
