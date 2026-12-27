import type { Customer, Order } from '../types';

const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
export const indiaDate = (value: string | Date) => dateFormatter.format(new Date(value));
export const previousMonth = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 2, 1)).toISOString().slice(0, 7);
export const monthDays = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
export function changePercent(current: number, previous: number) {
  return previous === 0 ? null : Math.round((current - previous) / previous * 100);
}

export function buildMerchantAnalytics(orders: Order[], registered: Customer[], month: string, now = new Date()) {
  const today = indiaDate(now);
  const days = month === today.slice(0, 7) ? Number(today.slice(8)) : monthDays(month);
  const validOrders = orders.filter(o => Number.isFinite(Date.parse(o.timestamp)) && indiaDate(o.timestamp) <= today);
  const groups = new Map<string, Order[]>();
  for (const o of validOrders) {
    const key = o.cid || o.phone || o.id;
    const group = groups.get(key) || [];
    group.push(o);
    groups.set(key, group);
  }
  const records = new Map(registered.map(c => [c.id, c]));
  const ids = new Set([...records.keys(), ...groups.keys()]);
  const customers = [...ids].map(id => {
    const visits = [...(groups.get(id) || [])].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
    const record = records.get(id);
    return {
      id, name: record?.name || visits[0]?.customer || 'Customer', phone: record?.phone || visits[0]?.phone || '',
      email: record?.email || visits[0]?.email || '', joined: record?.registeredAt || visits.at(-1)?.timestamp || '',
      visits, spend: Math.round(visits.reduce((sum, o) => sum + Math.round((o.salesAmount ?? o.amount)*100), 0))/100, first: visits.at(-1)?.timestamp,
    };
  }).sort((a, b) => b.spend - a.spend || a.name.localeCompare(b.name));

  function period(periodMonth: string, limit: number) {
    const end = `${periodMonth}-${String(Math.min(limit, monthDays(periodMonth))).padStart(2, '0')}`;
    const current = validOrders.filter(o => { const date = indiaDate(o.timestamp); return date.startsWith(periodMonth) && date <= end; });
    const activeIds = new Set(current.map(o => o.cid || o.phone || o.id));
    const active = customers.filter(c => activeIds.has(c.id));
    // Classify once per customer through this period's end, including same-month repeats.
    const countThroughEnd = (c: typeof customers[number]) => c.visits.filter(o => indiaDate(o.timestamp) <= end).length;
    const returning = active.filter(c => countThroughEnd(c) >= 2);
    const fresh = active.filter(c => countThroughEnd(c) === 1);
    const repeat = active.filter(c => countThroughEnd(c) >= 2);
    const loyal = active.filter(c => countThroughEnd(c) >= 5);
    const sales = Math.round(current.reduce((sum, o) => sum + Math.round((o.salesAmount ?? o.amount)*100), 0))/100;
    return { orders: current, active, fresh, returning, repeat, loyal, sales, average: current.length ? sales / current.length : 0 };
  }
  const current = period(month, days);
  const priorMonth = previousMonth(month);
  const previous = period(priorMonth, month === today.slice(0, 7) ? days : monthDays(priorMonth));
  const freshIds = new Set(current.fresh.map(c => c.id));
  const seen = new Set<string>();
  const daily = new Map<string, Order[]>();
  current.orders.forEach(o => { const day = indiaDate(o.timestamp); daily.set(day, [...(daily.get(day) || []), o]); });
  const growth = Array.from({ length: days }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`;
    for (const o of daily.get(date) || []) seen.add(o.cid || o.phone || o.id);
    const returning = customers.filter(c => seen.has(c.id) && c.visits.filter(o => indiaDate(o.timestamp) <= date).length >= 2).length;
    return { day: i + 1, total: seen.size, fresh: seen.size - returning, returning };
  });
  const heat = Array.from({ length: 7 }, () => Array<number>(4).fill(0));
  current.orders.forEach(o => {
    const d = new Date(Date.parse(o.timestamp) + 330 * 60000);
    heat[(d.getUTCDay() + 6) % 7][Math.floor(d.getUTCHours() / 6)]++;
  });
  const busiest = heat.map(row => row.reduce((sum, n) => sum + n, 0));
  const busiestDay = current.orders.length ? busiest.indexOf(Math.max(...busiest)) : -1;
  const newSpend = Math.round(current.orders.filter(o => freshIds.has(o.cid || o.phone || o.id)).reduce((sum, o) => sum + Math.round((o.salesAmount ?? o.amount)*100), 0))/100;
  return { customers, current, previous, priorMonth, growth, heat, busiestDay, days, newSpend, returningSpend: Math.round((current.sales-newSpend)*100)/100,
    comparisonLabel: month === today.slice(0, 7) ? `vs first ${Math.min(days, monthDays(priorMonth))} days of last month` : 'vs previous month' };
}
export type MerchantAnalytics = ReturnType<typeof buildMerchantAnalytics>;
export type MerchantCustomer = MerchantAnalytics['customers'][number];
