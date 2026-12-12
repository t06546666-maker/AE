export function isSalonCategory(categoryName?: string | null): boolean {
  return /\b(saloo?n|beauty|parlou?r|barber|spa|grooming)\b/i.test(String(categoryName || ''));
}

export type SalonService = {
  id: string;
  name: string;
  durationMins: number;
  chairs?: number;
  stylistNames?: string[];
  price: number;
  active: boolean;
};

export type SalonSlot = {
  time: string;
  endTime?: string;
  label: string;
  endLabel?: string;
  bookedCount: number;
  capacity: number;
  remaining: number;
  remainingForDuration: number;
  isBreak: boolean;
  isManualBreak?: boolean;
  breakLabel?: string;
  isPast: boolean;
  exceedsClose: boolean;
  isAvailable: boolean;
  occupants?: Array<{
    id: string;
    bookingNo: string;
    customerName: string;
    customerPhone?: string;
    source: 'app' | 'call' | 'walk_in' | 'quick_block';
    status: string;
    servicesLabel: string;
  }>;
};

export type SalonSettings = {
  services: SalonService[];
  slotStepMins: number;
  capacity: number;
  breakStart: string;
  breakEnd: string;
  offDays: number[];
  advanceDays: number;
  autoConfirm: boolean;
  stylists: string[];
};

export type SalonBooking = {
  id: string;
  bookingNo: string;
  merchantId: string;
  merchantName: string;
  merchantAddress?: string;
  merchantPhone?: string;
  customerId?: string | null;
  customerCode?: string | null;
  customerName: string;
  customerPhone?: string;
  source: 'app' | 'call' | 'walk_in' | 'quick_block';
  services: Array<{ id: string; name: string; durationMins: number; price: number }>;
  totalDurationMins: number;
  estimatedPrice: number;
  date: string;
  startTime: string;
  endTime: string;
  stylistPreference?: string;
  notes?: string;
  status: 'confirmed' | 'pending' | 'completed' | 'cancelled' | 'no_show';
  orderNo?: string;
  pointsAwarded?: number;
  billAmount?: number;
  createdAt: string;
};

export function todayISTDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function addDaysDate(baseDate: string, days: number): string {
  const d = new Date(`${baseDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function formatTime12(hhmm?: string): string {
  const m = /^(\d{2}):(\d{2})/.exec(String(hhmm || ''));
  if (!m) return hhmm || '';
  const h = Number(m[1]);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${m[2]} ${suffix}`;
}

export function formatShortDay(dateStr: string, todayStr: string): { top: string; num: string; weekdayNum: number } {
  const d = new Date(`${dateStr}T12:00:00Z`);
  const weekdayNum = d.getUTCDay();
  const tomorrowStr = addDaysDate(todayStr, 1);
  const dayLabel = dateStr === todayStr ? 'Today' : dateStr === tomorrowStr ? 'Tomorrow' : new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(d);
  const numLabel = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d);
  return { top: dayLabel, num: numLabel, weekdayNum };
}
