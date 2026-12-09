import React from 'react';
import { textOf } from '../test-utils/text';
import { create, act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { API_BASE_URL, TOKEN_KEY, onUnauthorized } from '../src/api/client';
import { RootNavigator } from '../src/navigation';
import { formatTime, formatTimeRange, nextDays, nowString } from '../src/utils/date';
import { groupAppointments, mergeSlots } from '../src/utils/appointments';

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const fetchMock = jest.fn();

type Rec = { path: string; method: string; body: any; auth: string | undefined };
type Reply = { status: number; body?: unknown };
let log: Rec[] = [];
let handler: (r: Rec) => Reply;

// Ngày fixture tính theo ngày hiện tại của máy (chuỗi naive như server) → test không lệch theo thời gian.
const TODAY = nowString().slice(0, 10);
const day = (offset: number) => nextDays(TODAY, offset + 1)[offset];
const back = (n: number) => { const d = new Date(`${TODAY}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const dmy = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;

const mkAppt = (id: number, start: string, o: Record<string, unknown> = {}) => {
  const [h, m] = [Number(start.slice(11, 13)), start.slice(14, 16)];
  return {
    id, contact_id: 1, contact_name: 'Nguyễn Văn An', type: 'tu_van_bao_hiem', type_label: 'Tư vấn bảo hiểm', title: `Hẹn ${id}`,
    start_at: start, end_at: `${start.slice(0, 11)}${String(h + 1).padStart(2, '0')}:${m}`, duration_min: 60,
    status: 'da_dat', status_label: 'Đã đặt', notes: '', retell_call_id: null, ...o,
  };
};

let appts: ReturnType<typeof mkAppt>[] = [];
let types: { id: string; label: string; duration_min: number }[] = [];
let availBody: (date: string, type: string) => Reply;
const TYPES = [{ id: 'tu_van_bao_hiem', label: 'Tư vấn bảo hiểm', duration_min: 60 }, { id: 'xem_nha', label: 'Xem nhà', duration_min: 60 }];

function fakeServer(r: Rec): Reply {
  const [p, qs] = r.path.split('?');
  if (p === '/api/auth/status') return { status: 200, body: { logged_in: true } };
  if (p === '/api/contacts') return { status: 200, body: { contacts: [] } };
  if (p === '/api/contacts/2') return { status: 200, body: { id: 2, name: 'Trần Thị Bình', phone: '', email: '', segment: 'bao_hiem', lead_source: '', lead_stage: 'moi', tags: '', notes: '', custom_fields: {}, consent_sms: 0 } };
  if (p === '/api/contacts/2/timeline') return { status: 200, body: { events: [] } };
  if (p === '/api/appointments') return { status: 200, body: { appointments: appts } };
  const m = p.match(/^\/api\/appointments\/(\d+)$/);
  if (m) {
    const a = appts.find((x) => x.id === Number(m[1]));
    return a ? { status: 200, body: { ...a, reminder_draft: 'x', reminder_note: 'y' } } : { status: 404, body: { error: 'Không tìm thấy cuộc hẹn.' } };
  }
  if (p === '/api/appointment-types') return { status: 200, body: { types, statuses: [], hours: { open: '08:00', close: '12:00' }, slot_min: 30 } };
  if (p === '/api/availability') {
    const q = new URLSearchParams(qs);
    return availBody(q.get('date') ?? '', q.get('type') ?? '');
  }
  return { status: 404, body: { error: 'Không tìm thấy đường dẫn API.' } };
}

// Giờ tenant giả: 08:00–12:00, slot 30 phút (KHÔNG phải 09:00–17:00/60) — chứng minh app không hardcode.
const tenantAvail = (date: string, type: string): Reply => ({
  status: 200,
  body: {
    date, type, duration_min: 60, hours: { open: '08:00', close: '12:00' }, slot_min: 30,
    slots: ['08:30', '10:00', '11:30'], booked: ['09:00', '09:30'], past: ['08:00'],
  },
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let tree: any = null;
const flush = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function mount() {
  await act(async () => {
    tree = create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <RootNavigator />
      </SafeAreaProvider>,
    );
  });
  await flush();
}
const text = () => textOf(tree!.toJSON());
const byId = (id: string) => tree!.root.findAll((n: any) => n.props?.testID === id);
const findBy = (id: string, prop: string) => byId(id).filter((n: any) => typeof n.props[prop] === 'function')[0];
const has = (id: string) => byId(id).length > 0;
const press = async (id: string) => { await act(async () => { await findBy(id, 'onPress').props.onPress(); }); await flush(); };
const textById = (id: string) => [byId(id)[0].props.children].flat().join('');
// Chữ bên trong 1 node (đi theo cây host, không theo props).
const nodeText = (n: any): string => n.findAll((x: any) => typeof x.type === 'string').flatMap((x: any) => x.children.filter((c: unknown) => typeof c === 'string')).join(' ');
const gets = (path: string) => log.filter((r) => r.path === path && r.method === 'GET');

async function openAppointments() {
  await mount();
  const labels = tree!.root.findAll((n: any) => typeof n.type === 'string' && textOf(n.props.children) === 'Lịch hẹn' && !n.props.testID);
  let tab: any = null;
  for (const l of labels) {
    let t: any = l;
    while (t && typeof t.props.onPress !== 'function') t = t.parent;
    if (t) { tab = t; break; }
  }
  await act(async () => { tab.props.onPress(); });
  await flush(40);
}
async function openAvailability() {
  await openAppointments();
  await press('appts-open-availability');
  await flush(40);
}

beforeEach(() => {
  store.clear();
  store.set(TOKEN_KEY, 'tok-test');
  log = [];
  types = TYPES;
  appts = [
    mkAppt(1, `${day(3)}T14:00`, { title: 'Tư vấn gói sức khỏe', notes: 'Mang theo CMND' }),
    mkAppt(2, `${day(1)}T09:30`, { contact_id: 2, contact_name: 'Trần Thị Bình', type: 'xem_nha', type_label: 'Xem nhà', status: 'da_xac_nhan', status_label: 'Đã xác nhận' }),
    mkAppt(3, `${back(2)}T10:00`, { title: 'Hẹn cũ gần', status: 'da_hoan_thanh', status_label: 'Đã hoàn thành' }),
    mkAppt(4, `${back(9)}T15:00`, { title: 'Hẹn cũ xa', status: 'da_huy', status_label: 'Đã hủy' }),
  ].sort((a, b) => (a.start_at < b.start_at ? -1 : 1)); // server trả start_at tăng dần
  handler = fakeServer;
  availBody = tenantAvail;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: any) => {
    const r: Rec = { path: String(url).replace(API_BASE_URL, ''), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body) : undefined, auth: init?.headers?.Authorization };
    log.push(r);
    const out = handler(r);
    return { status: out.status, ok: out.status >= 200 && out.status < 300, text: async () => (out.body === undefined ? '' : JSON.stringify(out.body)) };
  });
  onUnauthorized(null);
  (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
});
afterEach(async () => {
  jest.restoreAllMocks();
  if (tree) await act(async () => { tree!.unmount(); });
  tree = null;
});

describe('danh sách lịch hẹn', () => {
  it('tải bằng Bearer; "Sắp tới" trước "Đã qua", nhóm theo ngày DD/MM/YYYY', async () => {
    await openAppointments();
    expect(gets('/api/appointments')[0]?.auth).toBe('Bearer tok-test');
    const order = tree!.root.findAll((n: any) => typeof n.type === 'string' && ['section-upcoming', 'section-past'].includes(n.props?.testID)).map((n: any) => n.props.testID);
    expect(order).toEqual(['section-upcoming', 'section-past']);
    const t = text();
    expect(t.indexOf('Sắp tới')).toBeLessThan(t.indexOf('Đã qua'));
    for (const d of [day(1), day(3), back(2), back(9)]) expect(t).toContain(dmy(d));
    // trong "Sắp tới": ngày gần trước; trong "Đã qua": ngày mới nhất trước
    expect(t.indexOf(dmy(day(1)))).toBeLessThan(t.indexOf(dmy(day(3))));
    expect(t.indexOf(dmy(back(2)))).toBeLessThan(t.indexOf(dmy(back(9))));
    expect(t.indexOf(dmy(day(3)))).toBeLessThan(t.indexOf(dmy(back(2))));
  });
  it('card hiện giờ, khách, loại, trạng thái', async () => {
    await openAppointments();
    expect(text()).toContain('09:30–10:30');
    expect(text()).toContain('Trần Thị Bình');
    expect(text()).toContain('Xem nhà');
    expect(text()).toContain('Đã xác nhận');
  });
  it('kéo làm mới tải lại', async () => {
    await openAppointments();
    const n = gets('/api/appointments').length;
    await act(async () => { findBy('appts-refresh', 'onRefresh').props.onRefresh(); });
    await flush(40);
    expect(gets('/api/appointments').length).toBe(n + 1);
  });
  it('rỗng → thông báo tiếng Việt', async () => {
    appts = [];
    await openAppointments();
    expect(has('appts-empty')).toBe(true);
    expect(has('section-upcoming')).toBe(false);
  });
  it('lỗi 500 lần đầu → thông báo + Thử lại tải được', async () => {
    let fail = true;
    handler = (r) => (fail && r.path === '/api/appointments' ? { status: 500, body: { error: 'Máy chủ đang bận.' } } : fakeServer(r));
    await openAppointments();
    expect(text()).toContain('Không tải được lịch hẹn');
    expect(text()).toContain('Máy chủ đang bận.');
    fail = false;
    await press('appts-retry');
    expect(text()).toContain('Trần Thị Bình');
  });
  it('làm mới lỗi khi đã có dữ liệu → giữ dữ liệu cũ + banner', async () => {
    await openAppointments();
    handler = (r) => (r.path === '/api/appointments' ? { status: 500, body: { error: 'Lỗi tạm thời.' } } : fakeServer(r));
    await act(async () => { findBy('appts-refresh', 'onRefresh').props.onRefresh(); });
    await flush(40);
    expect(has('appts-error-banner')).toBe(true);
    expect(text()).toContain('Trần Thị Bình');
  });
  it('401 → về đăng nhập + xóa token', async () => {
    handler = (r) => (r.path === '/api/appointments' ? { status: 401, body: { error: 'Chưa đăng nhập.' } } : fakeServer(r));
    await openAppointments();
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(text()).toContain('Đăng nhập');
  });
  it('không có nút/biểu mẫu tạo-sửa-hủy; không gọi method ghi', async () => {
    await openAppointments();
    expect(text()).not.toMatch(/Tạo lịch|Đặt lịch|Hủy lịch|Sửa lịch/);
    expect(log.every((r) => r.method === 'GET')).toBe(true);
  });
});

describe('chi tiết lịch hẹn', () => {
  it('hiện đủ field: loại, tiêu đề, ngày + giờ LA, trạng thái, khách, ghi chú', async () => {
    await openAppointments();
    await press('appt-1');
    await flush(40);
    expect(gets('/api/appointments/1')[0]?.auth).toBe('Bearer tok-test');
    expect(textById('appt-type')).toBe('Tư vấn bảo hiểm');
    expect(textById('appt-title')).toBe('Tư vấn gói sức khỏe');
    expect(textById('appt-when')).toContain(`${dmy(day(3))} · 14:00–15:00`);
    expect(textById('appt-when')).toContain('Los Angeles');
    expect(textById('appt-status')).toContain('Đã đặt');
    expect(textById('appt-notes')).toContain('Mang theo CMND');
    expect(text()).not.toContain('reminder');
  });
  it('ghi chú trống → ẩn hàng', async () => {
    await openAppointments();
    await press('appt-2');
    await flush(40);
    expect(has('appt-notes')).toBe(false);
  });
  it('bấm tên khách → chi tiết liên hệ (M3) với đúng id', async () => {
    await openAppointments();
    await press('appt-2');
    await flush(40);
    await press('appt-open-contact');
    await flush(40);
    expect(log.some((r) => r.path === '/api/contacts/2')).toBe(true);
    expect(text()).toContain('Trần Thị Bình');
  });
  it('404 → báo lỗi + Thử lại', async () => {
    await openAppointments();
    appts = appts.filter((a) => a.id !== 1);
    await press('appt-1');
    await flush(40);
    expect(text()).toContain('Không tìm thấy cuộc hẹn.');
    expect(has('appt-retry')).toBe(true);
  });
  it('401 ở chi tiết → về đăng nhập + xóa token', async () => {
    await openAppointments();
    handler = (r) => (r.path === '/api/appointments/1' ? { status: 401, body: { error: 'Chưa đăng nhập.' } } : fakeServer(r));
    await press('appt-1');
    await flush(40);
    expect(store.has(TOKEN_KEY)).toBe(false);
  });
});

describe('xem lịch trống', () => {
  it('mở từ danh sách; chip loại từ API; 14 chip ngày hôm nay → +13', async () => {
    await openAvailability();
    expect(gets('/api/appointment-types')[0]?.auth).toBe('Bearer tok-test');
    expect(has('type-tu_van_bao_hiem') && has('type-xem_nha')).toBe(true);
    const dayChips = tree!.root.findAll((n: any) => typeof n.props?.testID === 'string' && /^day-\d{4}-/.test(n.props.testID) && typeof n.props.onPress === 'function');
    const ids = dayChips.map((n: any) => n.props.testID).filter((v: string, i: number, a: string[]) => a.indexOf(v) === i);
    expect(ids).toEqual(nextDays(TODAY, 14).map((d) => `day-${d}`));
    expect(ids).toHaveLength(14);
  });
  it('gọi /api/availability với ngày hôm nay + loại đầu tiên', async () => {
    await openAvailability();
    expect(log.some((r) => r.path === `/api/availability?date=${TODAY}&type=tu_van_bao_hiem`)).toBe(true);
  });
  it('slot theo giờ tenant từ API (08:00–12:00, 30 phút), không hardcode 09:00–17:00/60', async () => {
    await openAvailability();
    expect(textById('avail-hours')).toContain('08:00–12:00');
    expect(textById('avail-hours')).toContain('30 phút');
    const slotIds = tree!.root.findAll((n: any) => typeof n.type === 'string' && /^slot-/.test(n.props?.testID ?? '')).map((n: any) => n.props.testID);
    expect(slotIds).toEqual(['slot-08:00', 'slot-08:30', 'slot-09:00', 'slot-09:30', 'slot-10:00', 'slot-11:30']);
    expect(has('slot-17:00')).toBe(false);
  });
  it('slot đã đặt ghi "Đã đặt", đã qua ghi "Đã qua", trống không ghi chú; không slot nào bấm được', async () => {
    await openAvailability();
    expect(nodeText(byId('slot-09:00')[0])).toContain('Đã đặt');
    expect(nodeText(byId('slot-09:30')[0])).toContain('Đã đặt');
    expect(nodeText(byId('slot-08:00')[0])).toContain('Đã qua');
    expect(nodeText(byId('slot-10:00')[0])).not.toMatch(/Đã đặt|Đã qua/);
    const slots = tree!.root.findAll((n: any) => typeof n.type === 'string' && /^slot-/.test(n.props?.testID ?? ''));
    expect(slots.length).toBe(6);
    for (const s of slots) expect(typeof s.props.onPress).toBe('undefined');
    // không thành phần nào bên trong slot bấm được
    for (const s of slots) expect(s.findAll((n: any) => typeof n.props?.onPress === 'function')).toHaveLength(0);
  });
  it('đổi ngày / đổi loại gọi lại API với tham số mới; không gọi POST', async () => {
    await openAvailability();
    const d5 = day(5);
    await press(`day-${d5}`);
    expect(log.some((r) => r.path === `/api/availability?date=${d5}&type=tu_van_bao_hiem`)).toBe(true);
    await press('type-xem_nha');
    expect(log.some((r) => r.path === `/api/availability?date=${d5}&type=xem_nha`)).toBe(true);
    expect(log.every((r) => r.method === 'GET')).toBe(true);
  });
  it('chỉ hiện loại hiệu lực server trả (xem_nha vắng → không có chip xem nhà)', async () => {
    types = [TYPES[0]];
    await openAvailability();
    expect(has('type-tu_van_bao_hiem')).toBe(true);
    expect(has('type-xem_nha')).toBe(false);
  });
  it('server 400 → hiện nguyên message', async () => {
    availBody = () => ({ status: 400, body: { error: 'Loại hẹn này hiện không mở đặt lịch.' } });
    await openAvailability();
    expect(textById('avail-error')).toBe('Loại hẹn này hiện không mở đặt lịch.');
    expect(has('slot-10:00')).toBe(false);
  });
  it('lỗi tải loại hẹn → thông báo + Thử lại', async () => {
    let fail = true;
    handler = (r) => (fail && r.path === '/api/appointment-types' ? { status: 500, body: { error: 'Máy chủ đang bận.' } } : fakeServer(r));
    await openAvailability();
    expect(text()).toContain('Không tải được loại lịch hẹn');
    fail = false;
    await press('avail-types-retry');
    expect(has('type-tu_van_bao_hiem')).toBe(true);
  });
  it('401 khi tải lịch trống → về đăng nhập + xóa token', async () => {
    handler = (r) => (r.path.startsWith('/api/availability') ? { status: 401, body: { error: 'Chưa đăng nhập.' } } : fakeServer(r));
    await openAvailability();
    await flush(40);
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(text()).toContain('Đăng nhập');
  });
});

describe('hàm thuần', () => {
  const A = (id: number, start: string) => mkAppt(id, start) as any;
  it('groupAppointments: hôm nay trở đi = sắp tới (tăng dần), cũ hơn = đã qua (mới nhất trước), giờ tăng dần trong ngày', () => {
    const now = '2026-12-10T10:00';
    const g = groupAppointments([A(1, '2026-12-01T09:00'), A(2, '2026-12-05T09:00'), A(3, '2026-12-10T08:00'), A(4, '2026-12-10T15:00'), A(5, '2026-12-12T09:00')], now);
    expect(g.upcoming.map((x) => x.date)).toEqual(['2026-12-10', '2026-12-12']);
    expect(g.upcoming[0].items.map((a) => a.id)).toEqual([3, 4]); // hôm nay gồm cả giờ đã trôi qua
    expect(g.past.map((x) => x.date)).toEqual(['2026-12-05', '2026-12-01']);
    expect(groupAppointments([], now)).toEqual({ upcoming: [], past: [] });
  });
  it('mergeSlots: gộp + sắp theo giờ', () => {
    expect(mergeSlots({ slots: ['10:00'], booked: ['09:00'], past: ['08:00'] })).toEqual([
      { time: '08:00', state: 'past' }, { time: '09:00', state: 'booked' }, { time: '10:00', state: 'free' },
    ]);
  });
  it('nowString / formatTime / formatTimeRange / nextDays', () => {
    expect(nowString(new Date(2026, 11, 9, 7, 5))).toBe('2026-12-09T07:05');
    expect(formatTime('2026-12-09T14:00')).toBe('14:00');
    expect(formatTime('')).toBe('');
    expect(formatTimeRange('2026-12-09T14:00', '2026-12-09T15:00')).toBe('14:00–15:00');
    expect(formatTimeRange('2026-12-09T14:00', '')).toBe('14:00');
    expect(nextDays('2026-12-30T10:00', 3)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(nextDays('2028-02-28', 3)).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
    expect(nextDays('xx', 3)).toEqual([]);
  });
});

describe('QC M5 bổ sung (đường lỗi chính chưa được bao phủ)', () => {
  it('Q1 chi tiết lịch hẹn đã bị xóa → 404 + Thử lại, khôi phục rồi Thử lại thì vào được', async () => {
    await openAppointments();
    const saved = [...appts];
    appts = appts.filter((a) => a.id !== 1);
    await press('appt-1');
    await flush(40);
    expect(text()).toContain('Không tìm thấy cuộc hẹn.');
    expect(has('appt-retry')).toBe(true);
    appts = saved; // khôi phục phía server
    await press('appt-retry');
    await flush(40);
    expect(text()).toContain('Tư vấn gói sức khỏe');
    expect(text()).toContain('Mang theo CMND');
  });
  it('Q2 lịch đã hủy vẫn hiện trong danh sách với trạng thái "Đã hủy" (status thật da_huy của server)', async () => {
    await openAppointments();
    expect(text()).toContain('Đã hủy');
    expect(text()).toContain('Đã hoàn thành');
    expect(text().indexOf('Đã qua')).toBeLessThan(text().lastIndexOf('Đã hủy'));
  });
  it('Q3 kéo làm mới gặp 401 sau khi đã có dữ liệu → về đăng nhập + xóa token', async () => {
    await openAppointments();
    expect(text()).toContain('Trần Thị Bình');
    handler = (r) => (r.path === '/api/appointments' ? { status: 401, body: { error: 'Chưa đăng nhập.' } } : fakeServer(r));
    await act(async () => { findBy('appts-refresh', 'onRefresh').props.onRefresh(); });
    await flush(40);
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(text()).toContain('Đăng nhập');
  });
  it('Q4 nhóm ngày qua giao thừa năm: 31/12 + 01/01 năm sau = sắp tới, 30/12 = đã qua', async () => {
    const A = (id: number, start: string) => mkAppt(id, start) as any;
    const g = groupAppointments(
      [A(1, '2026-12-30T09:00'), A(2, '2026-12-31T09:00'), A(3, '2027-01-01T09:00'), A(4, '2027-01-02T09:00')],
      '2026-12-31T10:00',
    );
    expect(g.upcoming.map((x) => x.date)).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
    expect(g.past.map((x) => x.date)).toEqual(['2026-12-30']);
  });
});
