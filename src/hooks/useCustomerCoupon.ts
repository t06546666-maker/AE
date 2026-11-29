import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {apiFetch} from '../api';
export type CustomerCoupon={value:number;issuedAt?:string;merchantName?:string;status:'available'|'expired'|'redeemed'|'processing';code?:string;revealed:boolean;expiresAt:string};
export function useCustomerCoupon(customerId:string,enabled=true){
 const client=useQueryClient(),queryKey=['customer','shop-coupon',customerId];
 const query=useQuery({queryKey,enabled,queryFn:({signal})=>apiFetch<{coupon:CustomerCoupon|null}>('/api/customer/shop-coupon',{signal}),staleTime:30000,refetchInterval:30000});
 const reveal=useMutation({mutationFn:()=>apiFetch<{coupon:CustomerCoupon}>('/api/customer/shop-coupon/reveal',{method:'POST'}),onSuccess:data=>client.setQueryData(queryKey,data)});
 return {query,reveal};
}
