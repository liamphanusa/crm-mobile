// Server trả "YYYY-MM-DD" hoặc "YYYY-MM-DD HH:MM:SS" → hiện "DD/MM/YYYY" (ngày, không đổi múi giờ).
export function formatDate(s: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s ?? '';
}

// ---- Lịch hẹn (M5): mọi giờ là chuỗi naive 'YYYY-MM-DDTHH:MM' (giờ Los Angeles của server), không đổi múi giờ. ----
const p2 = (n: number) => String(n).padStart(2, '0');

/** Giờ hiện tại của thiết bị dạng 'YYYY-MM-DDTHH:MM' (cùng định dạng start_at). */
export function nowString(d: Date = new Date()): string {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

/** 'YYYY-MM-DDTHH:MM' → 'HH:MM' ('' nếu sai dạng). */
export function formatTime(s: string | null | undefined): string {
  const m = /[T ](\d{2}:\d{2})/.exec(s ?? '');
  return m ? m[1] : '';
}

/** 'HH:MM–HH:MM' từ start_at/end_at (chỉ có giờ bắt đầu nếu thiếu end_at). */
export function formatTimeRange(start: string | null | undefined, end: string | null | undefined): string {
  const a = formatTime(start);
  const b = formatTime(end);
  return a && b ? `${a}–${b}` : a;
}

/** Các ngày liên tiếp bắt đầu từ ngày của `now` ('YYYY-MM-DD'), `count` ngày (thuần lịch, không phụ thuộc múi giờ máy). */
export function nextDays(now: string, count: number): string[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(now);
  if (!m) return [];
  const base = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(base + i * 86400000);
    return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
  });
}

/** Nhãn ngắn cho chip ngày: 'DD/MM'. */
export const formatDayMonth = (s: string): string => {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[2]}/${m[1]}` : s;
};

// ---- Cuộc gọi (M6): created_at của server là UTC 'YYYY-MM-DD HH:MM:SS' (SQLite datetime('now')). ----
/** Parse chuỗi UTC của server → Date (null nếu sai dạng). */
export function parseUtc(s: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s ?? '');
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)));
  return Number.isNaN(d.getTime()) ? null : d;
}

const laFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** UTC 'YYYY-MM-DD HH:MM:SS' → 'HH:MM DD/MM/YYYY' theo giờ Los Angeles (tự tính PST/PDT). Sai dạng → trả nguyên chuỗi. */
export function formatLosAngeles(utc: string | null | undefined): string {
  const d = parseUtc(utc);
  if (!d) return utc ?? '';
  const p: Record<string, string> = {};
  for (const part of laFormat.formatToParts(d)) p[part.type] = part.value;
  return `${p.hour}:${p.minute} ${p.day}/${p.month}/${p.year}`;
}
