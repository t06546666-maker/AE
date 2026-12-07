import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import { formatTime12, type SalonBooking } from './salonUtils';

export const BOOKING_REMINDER_MINUTES = [60, 30, 15, 5] as const;
const REMINDER_CHANNEL_ID = 'ae_booking_reminders';
const STORAGE_IDS_KEY = 'ae_customer_booking_reminder_ids_v1';

let channelReady = false;

function hashNotificationId(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 1) || 1;
}

function slotStartEpochMs(date: string, startTime: string): number {
  const cleanDate = String(date || '').trim();
  const cleanTime = String(startTime || '').slice(0, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) || !/^\d{2}:\d{2}$/.test(cleanTime)) {
    return NaN;
  }
  return Date.parse(`${cleanDate}T${cleanTime}:00+05:30`);
}

function reminderTitle(minsBefore: number, shopName: string): string {
  if (minsBefore >= 60) return `Appointment in 1 hour (${shopName})`;
  return `Appointment in ${minsBefore} mins (${shopName})`;
}

async function ensureChannelAndPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    if (!channelReady) {
      await LocalNotifications.createChannel({
        id: REMINDER_CHANNEL_ID,
        name: 'Salon Slot Reminders',
        description: '1 hour, 30 minute, 15 minute, and 5 minute reminders before your salon booking',
        importance: 4,
        visibility: 1,
        vibration: true,
      });
      channelReady = true;
    }
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display === 'granted') return true;
    if (perm.display === 'denied') return false;
    const req = await LocalNotifications.requestPermissions();
    return req.display === 'granted';
  } catch {
    return false;
  }
}

function loadStoredIds(): number[] {
  try {
    const raw = localStorage.getItem(STORAGE_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => Number.isInteger(x) && x > 0) : [];
  } catch {
    return [];
  }
}

function saveStoredIds(ids: number[]): void {
  try {
    localStorage.setItem(STORAGE_IDS_KEY, JSON.stringify(ids));
  } catch {
    /* ignore storage quota limits */
  }
}

export async function clearCustomerBookingReminders(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const pending = await LocalNotifications.getPending();
    const pendingIds = (pending.notifications || [])
      .filter((n) => n.extra && (n.extra as Record<string, unknown>).aeBookingAlert === true)
      .map((n) => n.id);
    const storedIds = loadStoredIds();
    const allIds = [...new Set([...pendingIds, ...storedIds])];
    if (allIds.length > 0) {
      await LocalNotifications.cancel({
        notifications: allIds.map((id) => ({ id })),
      });
    }
    saveStoredIds([]);
  } catch {
    /* ignore cancellation errors on unsupported WebViews */
  }
}

export function buildRemindersForBooking(booking: SalonBooking, nowMs = Date.now()): LocalNotificationSchema[] {
  if (!['pending', 'confirmed'].includes(booking.status)) return [];
  const startMs = slotStartEpochMs(booking.date, booking.startTime);
  if (!Number.isFinite(startMs)) return [];
  const srvNames = (booking.services || []).map((s) => s.name).join(', ') || 'Salon Service';
  const shopName = booking.merchantName || 'AE Salon';
  const out: LocalNotificationSchema[] = [];

  for (const offsetMins of BOOKING_REMINDER_MINUTES) {
    const fireAtMs = startMs - offsetMins * 60_000;
    if (fireAtMs <= nowMs + 5_000) continue;
    out.push({
      id: hashNotificationId(`${booking.id}:${offsetMins}`),
      title: reminderTitle(offsetMins, shopName),
      body: `Your ${srvNames} slot (${booking.bookingNo}) starts at ${formatTime12(booking.startTime)}.`,
      channelId: REMINDER_CHANNEL_ID,
      schedule: {
        at: new Date(fireAtMs),
        allowWhileIdle: true,
      },
      extra: {
        aeBookingAlert: true,
        bookingId: booking.id,
        offsetMins,
        url: '/customer/bookings',
      },
    });
  }
  return out;
}

export async function syncCustomerBookingReminders(bookings: SalonBooking[]): Promise<number> {
  if (!Capacitor.isNativePlatform()) return 0;
  try {
    const nowMs = Date.now();
    const notifications: LocalNotificationSchema[] = [];
    for (const booking of bookings) {
      notifications.push(...buildRemindersForBooking(booking, nowMs));
    }
    await clearCustomerBookingReminders();
    if (notifications.length === 0) return 0;

    const granted = await ensureChannelAndPermission();
    if (!granted) return 0;

    await LocalNotifications.schedule({ notifications });
    saveStoredIds(notifications.map((n) => n.id));
    return notifications.length;
  } catch {
    return 0;
  }
}

export async function scheduleBookingCountdownAlerts(booking: SalonBooking): Promise<number> {
  if (!Capacitor.isNativePlatform()) return 0;
  try {
    const notifications = buildRemindersForBooking(booking, Date.now());
    const bookingIds = BOOKING_REMINDER_MINUTES.map((mins) => ({
      id: hashNotificationId(`${booking.id}:${mins}`),
    }));
    await LocalNotifications.cancel({ notifications: bookingIds }).catch(() => {});
    if (notifications.length === 0) return 0;

    const granted = await ensureChannelAndPermission();
    if (!granted) return 0;

    await LocalNotifications.schedule({ notifications });
    const merged = [...new Set([...loadStoredIds(), ...notifications.map((n) => n.id)])];
    saveStoredIds(merged);
    return notifications.length;
  } catch {
    return 0;
  }
}
