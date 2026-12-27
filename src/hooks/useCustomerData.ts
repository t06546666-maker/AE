import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, queryString } from '../api';

export type ActivityItem = {
  id: string;
  created_at: string;
  type: 'earn' | 'redeem' | 'bonus';
  merchant_name?: string;
  amount?: number;
  billTotal?: number;
  customerPayable?: number | null;
  merchantDiscount?: number | null;
  aeDiscount?: number | null;
  couponDiscount?: number | null;
  totalDiscount?: number | null;
  accountingDetailsRecorded?: boolean;
  paymentStatus?: string;
  points: number;
  reason?: string;
  bonus_kind?: 'welcome';
  source?: 'system';
};

export type CustomerDashboard = {
  reward_points: number;
  purchase_count?: number;
  activity: ActivityItem[];
};

export type CustomerMerchantCategory = {
  id: string;
  name: string;
};

export type CustomerMerchant = {
  image_url?: string | null;
  images?: string[];
  id: string;
  merchant_name: string;
  phone?: string;
  category?: string;
  address?: string;
  latitude?: number | null;
  longitude?: number | null;
  route_name?: string | null;
  opening_time?: string | null;
  closing_time?: string | null;
  created_at: string;
};

export type CustomerOffer = {
  id: string;
  title: string;
  description: string;
  imageUrl?: string;
  bannerImageUrl?: string | null;
  offerImageUrl?: string;
  merchant_id?: string;
  merchant_name?: string;
  merchant_raw_name?: string;
  merchant_code?: string;
  merchant_phone?: string;
  merchant_address?: string;
  category?: string;
  expires_at: string;
  distance?: number;
  latitude?: number | null;
  longitude?: number | null;
  is_trending?: boolean;
};

export type PaginationMeta = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type CustomerTransactionSummary = {
  welcome_bonus_points?: number;
  total_earned: number;
  total_redeemed: number;
  purchase_count: number;
  redemption_count: number;
  monthly_activity: Array<{ month: string; earned: number; redeemed: number }>;
};

export function useCustomerDashboard(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ['customer', 'dashboard'],
    queryFn: ({ signal }) => apiFetch<CustomerDashboard>('/api/customer/dashboard', { signal }),
    refetchInterval: 30000,
    refetchOnWindowFocus: true,
  });
}

export function useCustomerTransactions(page: number) {
  return useQuery({
    queryKey: ['customer', 'transactions', page],
    queryFn: ({ signal }) => apiFetch<{ transactions: ActivityItem[], pagination: PaginationMeta, summary: CustomerTransactionSummary }>(`/api/customer/transactions?${queryString({ page, pageSize: 20 })}`, { signal }),
    staleTime: 60000
  });
}

export function useCustomerCategories() {
  return useQuery({
    queryKey: ['customer', 'categories'],
    queryFn: ({ signal }) => apiFetch<{ categories: CustomerMerchantCategory[] }>('/api/customer/categories', { signal }),
    staleTime: 300000,
  });
}

export function useCustomerMerchants(page: number, search?: string, categoryId?: string, location?: { latitude?: number; longitude?: number; routeGroup?: 'all' | 'chittur' | 'thathamangalam' } | null, enabled = true) {
  return useQuery({
    queryKey: ['customer', 'merchants', page, search, categoryId, location?.latitude, location?.longitude, location?.routeGroup],
    queryFn: ({ signal }) => apiFetch<{ merchants: CustomerMerchant[], pagination: PaginationMeta }>(`/api/customer/merchants?${queryString({ page, pageSize: 20, search, categoryId, latitude: location?.latitude, longitude: location?.longitude, routeGroup: location?.routeGroup })}`, { signal }),
    staleTime: 120000,
    enabled,
  });
}

export function useCustomerOffers(enabled = true, location?: { latitude?: number; longitude?: number } | null) {
  return useQuery({
    queryKey: ['customer', 'offers', location?.latitude, location?.longitude],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (location?.latitude != null && location?.longitude != null) {
        params.set('latitude', String(location.latitude));
        params.set('longitude', String(location.longitude));
      }
      const qs = params.toString();
      return apiFetch<{ offers: CustomerOffer[] }>(`/api/customer/offers${qs ? '?' + qs : ''}`, { signal });
    },
    staleTime: 120000,
    enabled,
  });
}

export function useCustomerRedeemReward() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (offerId: string) =>
      apiFetch<{ success: boolean; points_used: number }>('/api/customer/redeem', {
        method: 'POST',
        body: JSON.stringify({ offer_id: offerId }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['customer'] });
    },
  });
}

export function useCustomerApplyReferral() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      apiFetch<{ success: boolean; points_awarded: number }>('/api/customer/referral/apply', {
        method: 'POST',
        body: JSON.stringify({ code }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['customer'] });
    },
  });
}

export function useUpdateCustomerPreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (updates: {
      push_token?: string;
      push_enabled?: boolean;
      whatsapp_enabled?: boolean;
      location_enabled?: boolean;
    }) =>
      apiFetch<{ success: boolean }>('/api/customer/preferences', {
        method: 'PUT',
        body: JSON.stringify(updates),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['customer'] });
    },
  });
}
