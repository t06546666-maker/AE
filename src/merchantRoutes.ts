import {useQuery} from '@tanstack/react-query';
import {apiFetch} from './api';
export const MERCHANT_ROUTES = ['Chittur 1', 'Chittur 2', 'Chittur 3', 'Thathamangalam 1', 'Thathamangalam 2', 'Thathamangalam 3'] as const;

// Reference coverage supplied by the AE weekly route plan. Not GPS geofences.
export const ROUTE_REFERENCE = [
  { route: 'Chittur 1', day: 'Monday', from: 'Chittur Hospital', via: 'Chittur Court', to: 'Post Office Junction', remarks: '' },
  { route: 'Chittur 2', day: 'Tuesday', from: 'Post Office Junction', via: 'Vadakathara Junction', to: 'Anikode Junction', remarks: '' },
  { route: 'Chittur 3', day: 'Wednesday', from: 'Anikode Junction', via: 'Thekkagramam', to: 'Mettupalayam', remarks: '' },
  { route: 'Thathamangalam 1', day: 'Thursday', from: 'Mettupalayam', via: 'Thathamangalam', to: 'Thathamangalam Taxi Stand', remarks: '' },
  { route: 'Thathamangalam 2', day: 'Friday', from: 'Taxi Stand', via: '', to: 'Koshakada', remarks: '' },
  { route: 'Thathamangalam 3', day: 'Saturday', from: 'Palimokku', via: 'Kammanthara', to: 'Taxi Stand', remarks: 'Admin-related work / meetings' },
] as const;

export function routeLabel(route: string) {
  const reference = ROUTE_REFERENCE.find(item => item.route === route);
  return reference ? `${route} (${[reference.from, reference.via, reference.to].filter(Boolean).join(' → ')})` : route;
}

export type RouteCatalog={locations:string[];routes:{name:string;location:string;from:string;to:string;active:boolean}[]};
export function useMerchantRoutes(){const q=useQuery({queryKey:['merchant-route-catalog'],queryFn:()=>apiFetch<RouteCatalog>('/api/merchant-routes'),refetchInterval:30000});return {...q,routes:q.data?.routes.filter(r=>r.active!==false).map(r=>r.name)||[...MERCHANT_ROUTES]};}
