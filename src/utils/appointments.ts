// Hàm thuần cho lịch hẹn (M5): nhóm theo ngày, gộp slot. `now` là chuỗi 'YYYY-MM-DDTHH:MM' để test được.
import type { Appointment, Availability } from '../api/appointments';

export type DayGroup = { date: string; items: Appointment[] };

/**
 * Nhóm theo ngày (substr(start_at,1,10)). "Sắp tới" = từ ngày hôm nay trở đi, ngày tăng dần;
 * "Đã qua" = ngày cũ hơn hôm nay, ngày mới nhất trước. Trong 1 ngày: giờ tăng dần.
 */
export function groupAppointments(list: Appointment[], now: string): { upcoming: DayGroup[]; past: DayGroup[] } {
  const today = now.slice(0, 10);
  const byDay = new Map<string, Appointment[]>();
  for (const a of list) {
    const day = (a.start_at ?? '').slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), a]);
  }
  const groups: DayGroup[] = [...byDay.entries()]
    .map(([date, items]) => ({ date, items: [...items].sort((x, y) => (x.start_at < y.start_at ? -1 : x.start_at > y.start_at ? 1 : 0)) }))
    .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
  return {
    upcoming: groups.filter((g) => g.date >= today),
    past: groups.filter((g) => g.date < today).reverse(),
  };
}

export type SlotState = 'free' | 'booked' | 'past';
/** Gộp slots/booked/past của server thành 1 dãy theo giờ tăng dần (giờ mở/đóng + slot_min do server quyết định). */
export function mergeSlots(av: Pick<Availability, 'slots' | 'booked' | 'past'>): { time: string; state: SlotState }[] {
  const all: { time: string; state: SlotState }[] = [
    ...(av.slots ?? []).map((time) => ({ time, state: 'free' as const })),
    ...(av.booked ?? []).map((time) => ({ time, state: 'booked' as const })),
    ...(av.past ?? []).map((time) => ({ time, state: 'past' as const })),
  ];
  return all.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}
