import {useQuery} from '@tanstack/react-query';
import {apiFetch} from '../api';
export function useCouponVisibility(){
 const query=useQuery({queryKey:['coupon-visibility'],queryFn:({signal})=>apiFetch<{visible:boolean}>('/api/coupon-visibility',{signal}),staleTime:0,refetchInterval:30000,refetchOnWindowFocus:true,retry:1});
 return query.isSuccess&&query.data.visible===true;
}
