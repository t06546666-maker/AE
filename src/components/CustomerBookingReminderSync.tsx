import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../api';
import { syncCustomerBookingReminders } from '../customerBookingAlerts';
import type { SalonBooking } from '../salonUtils';

export function CustomerBookingReminderSync() {
  const navigate = useNavigate();
  const isNative = Capacitor.isNativePlatform();

  const query = useQuery({
    queryKey: ['customer-salon-bookings'],
    enabled: isNative,
    queryFn: ({ signal }) => apiFetch<{ bookings: SalonBooking[] }>('/api/customer/salon-bookings', { signal }),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!isNative || !query.data?.bookings) return;
    void syncCustomerBookingReminders(query.data.bookings);
  }, [isNative, query.data?.bookings]);

  useEffect(() => {
    if (!isNative) return;
    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;
    void LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
      const url = event.notification?.extra?.url;
      if (typeof url === 'string' && url.startsWith('/')) {
        navigate(url);
      }
    }).then((listener) => {
      if (disposed) void listener.remove().catch(() => {});
      else handle = listener;
    }).catch(() => {});
    return () => {
      disposed = true;
      if (handle) void handle.remove().catch(() => {});
    };
  }, [isNative, navigate]);

  return null;
}
