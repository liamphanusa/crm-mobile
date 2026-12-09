import React from 'react';
import { textOf } from '../test-utils/text';
import { create, act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { API_BASE_URL, TOKEN_KEY, onUnauthorized } from '../src/api/client';
import { RootNavigator } from '../src/navigation';
import { formatLosAngeles } from '../src/utils/date';

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const fetchMock = jest.fn();

type Rec = { path: string; method: string; body: any; auth: string | undefined };
type Reply = { status: number; body?: unknown };
let log: Rec[] = [];
let handler: (r: Rec) => Reply;


const mkCall = (id: number, o: Record<string, unknown> = {}) => ({
  id, call_id: `call_${id}`, from_number: `+1714555000${id}`, to_number: '+16576795268', direction: 'inbound',
  outcome: 'khach_that', outcome_label: 'Khách thật', need: 'bao_hiem', need_label: 'Bảo hiểm',
  summary: `Tóm tắt ${id}`, transcript: '', contact_id: null, contact_name: null,
  appointment_id: null, appt_start_at: null, appt_type: null, appt_type_label: null,
  recording_consent: 1, created_at: '2026-12-09 18:30:00', ...o,
});

// Server trả mới nhất trước (ORDER BY created_at DESC, id DESC) — fixture cố ý KHÔNG theo id để chứng minh app không tự sắp lại.
let calls: ReturnType<typeof mkCall>[] = [];
function fakeServer(r: Rec): Reply {
  const p = r.path.split('?')[0];
  if (p === '/api/auth/status') return { status: 200, body: { logged_in: true } };
  if (p === '/api/contacts') return { status: 200, body: { contacts: [] } };
  if (p === '/api/contacts/7') return { status: 200, body: { id: 7, name: 'Lê Văn Cường', phone: '', email: '', segment: 'bao_hiem', lead_source: '', lead_stage: 'moi', tags: '', notes: '', custom_fields: {}, consent_sms: 0 } };
  if (p === '/api/contacts/7/timeline') return { status: 200, body: { events: [] } };
  if (p === '/api/appointments/9') return { status: 200, body: { id: 9, contact_id: 7, contact_name: 'Lê Văn Cường', type: 'xem_nha', type_label: 'Xem nhà', title: 'Hẹn xem nhà', start_at: '2026-12-15T10:00', end_at: '2026-12-15T11:00', duration_min: 60, status: 'da_dat', status_label: 'Đã đặt', notes: '' } };
  if (p === '/api/retell/calls') return { status: 200, body: { calls } };
  const m = p.match(/^\/api\/retell\/calls\/(\d+)$/);
  if (m) {
    const c = calls.find((x) => x.id === Number(m[1]));
    return c ? { status: 200, body: c } : { status: 404, body: { error: 'Không tìm thấy cuộc gọi.' } };
  }
  return { status: 404, body: { error: 'Không tìm thấy đường dẫn API.' } };
}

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
const nodeText = (n: any): string => n.findAll((x: any) => typeof x.type === 'string').flatMap((x: any) => x.children.filter((c: unknown) => typeof c === 'string')).join(' ');
const gets = (path: string) => log.filter((r) => r.path === path && r.method === 'GET');

async function openCalls() {
  await mount();
  const labels = tree!.root.findAll((n: any) => typeof n.type === 'string' && textOf(n.props.children) === 'Cuộc gọi' && !n.props.testID);
  let tab: any = null;
  for (const l of labels) {
    let t: any = l;
    while (t && typeof t.props.onPress !== 'function') t = t.parent;
    if (t) { tab = t; break; }
  }
  await act(async () => { tab.props.onPress(); });
  await flush(40);
}

beforeEach(() => {
  store.clear();
  store.set(TOKEN_KEY, 'tok-test');
  log = [];
  calls = [
    mkCall(5, { contact_id: 7, contact_name: 'Lê Văn Cường', appointment_id: 9, appt_start_at: '2026-12-15T10:00', appt_type: 'xem_nha', appt_type_label: 'Xem nhà', need: 'bat_dong_san', need_label: 'Bất động sản', created_at: '2026-12-09 18:30:00', transcript: 'AI: Xin chào.\nKhách: Tôi muốn xem nhà.', summary: 'Khách muốn xem nhà.' }),
    mkCall(3, { outcome: 'nghi_spam', outcome_label: 'Nghi spam', need: 'khac', need_label: 'Khác', created_at: '2026-12-09 17:00:00', recording_consent: 0 }),
    mkCall(4, { outcome: 'robot_im_lang', outcome_label: 'Robot – im lặng', need: '', need_label: '', summary: '', created_at: '2026-12-08 09:00:00', direction: 'outbound' }),
  ];
  handler = fakeServer;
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

describe('danh sách cuộc gọi', () => {
  it('tải bằng Bearer; đúng thứ tự server trả (không tự sắp lại)', async () => {
    await openCalls();
    expect(gets('/api/retell/calls')[0]?.auth).toBe('Bearer tok-test');
    const ids = tree!.root.findAll((n: any) => typeof n.type === 'string' && /^call-\d+$/.test(n.props?.testID ?? '')).map((n: any) => n.props.testID);
    expect(ids).toEqual(['call-5', 'call-3', 'call-4']);
  });
  it('tên khách hoặc SĐT khi chưa có tên; có SĐT; giờ LA có nhãn', async () => {
    await openCalls();
    const withName = nodeText(byId('call-5')[0]);
    expect(withName).toContain('Lê Văn Cường');
    expect(withName).toContain('+17145550005');
    expect(withName).toMatch(/10:30 09\/12\/2026\s+\(giờ Los Angeles\)/);
    const noName = nodeText(byId('call-3')[0]);
    expect(noName).toContain('+17145550003');
    expect(noName).toContain('09:00 09/12/2026');
  });
  it('chip kết quả đúng nhãn server; chip nhu cầu khi có', async () => {
    await openCalls();
    expect(nodeText(byId('call-5')[0])).toContain('Khách thật');
    expect(nodeText(byId('call-5')[0])).toContain('Bất động sản');
    expect(nodeText(byId('call-3')[0])).toContain('Nghi spam');
    expect(nodeText(byId('call-4')[0])).toContain('Robot – im lặng');
    expect(nodeText(byId('call-4')[0])).not.toMatch(/Bảo hiểm|Bất động sản|Khác/);
  });
  it('marker "Đã đặt lịch" chỉ khi có appointment_id', async () => {
    await openCalls();
    expect(has('call-booked-5')).toBe(true);
    expect(has('call-booked-3')).toBe(false);
    expect(has('call-booked-4')).toBe(false);
    expect(nodeText(byId('call-3')[0])).not.toContain('Đã đặt lịch');
  });
  it('kéo làm mới tải lại', async () => {
    await openCalls();
    const n = gets('/api/retell/calls').length;
    await act(async () => { findBy('calls-refresh', 'onRefresh').props.onRefresh(); });
    await flush(40);
    expect(gets('/api/retell/calls').length).toBe(n + 1);
  });
  it('rỗng → thông báo tiếng Việt', async () => {
    calls = [];
    await openCalls();
    expect(has('calls-empty')).toBe(true);
    expect(text()).toContain('Chưa có cuộc gọi');
  });
  it('lỗi 500 lần đầu → thông báo + Thử lại tải được', async () => {
    let fail = true;
    handler = (r) => (fail && r.path === '/api/retell/calls' ? { status: 500, body: { error: 'Máy chủ đang bận.' } } : fakeServer(r));
    await openCalls();
    expect(text()).toContain('Không tải được cuộc gọi');
    expect(text()).toContain('Máy chủ đang bận.');
    fail = false;
    await press('calls-retry');
    expect(text()).toContain('Lê Văn Cường');
  });
  it('làm mới lỗi khi đã có dữ liệu → giữ dữ liệu cũ + banner', async () => {
    await openCalls();
    handler = (r) => (r.path === '/api/retell/calls' ? { status: 500, body: { error: 'Lỗi tạm thời.' } } : fakeServer(r));
    await act(async () => { findBy('calls-refresh', 'onRefresh').props.onRefresh(); });
    await flush(40);
    expect(has('calls-error-banner')).toBe(true);
    expect(text()).toContain('Lê Văn Cường');
  });
  it('401 → về đăng nhập + xóa token', async () => {
    handler = (r) => (r.path === '/api/retell/calls' ? { status: 401, body: { error: 'Chưa đăng nhập.' } } : fakeServer(r));
    await openCalls();
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(text()).toContain('Đăng nhập');
  });
  it('chỉ gọi GET; không nút ghi/phát âm thanh; không bịa kết quả khác', async () => {
    await openCalls();
    expect(log.every((r) => r.method === 'GET')).toBe(true);
    expect(text()).not.toMatch(/Phát|Nghe|Tải ghi âm|Để lại tin nhắn|Không nghe máy/);
  });
});

describe('chi tiết cuộc gọi', () => {
  it('đủ field của cuộc gọi có liên hệ + lịch hẹn', async () => {
    await openCalls();
    await press('call-5');
    await flush(40);
    expect(gets('/api/retell/calls/5')[0]?.auth).toBe('Bearer tok-test');
    expect(textById('call-contact-name')).toBe('Lê Văn Cường');
    expect(textById('call-from')).toBe('+17145550005');
    expect(textById('call-to')).toBe('+16576795268');
    expect(textById('call-direction')).toBe('Gọi đến');
    expect(textById('call-when')).toBe('10:30 09/12/2026 (giờ Los Angeles)');
    expect(textById('call-outcome')).toBe('Khách thật');
    expect(textById('call-need')).toBe('Bất động sản');
    expect(textById('call-consent')).toContain('đã đồng ý');
    expect(textById('call-id')).toBe('call_5');
    expect(textById('call-summary')).toBe('Khách muốn xem nhà.');
    expect(textById('call-transcript')).toContain('Tôi muốn xem nhà.');
    expect(nodeText(byId('call-open-appointment')[0])).toContain('15/12/2026 10:00');
    expect(nodeText(byId('call-open-appointment')[0])).toContain('Xem nhà');
  });
  it('cuộc gọi không liên hệ/lịch hẹn/bản ghi: "—", chưa đồng ý ghi âm, Gọi ra, ẩn link + bản ghi', async () => {
    await openCalls();
    await press('call-4');
    await flush(40);
    expect(textById('call-contact-name')).toBe('—');
    expect(textById('call-need')).toBe('—');
    expect(textById('call-summary')).toBe('—');
    expect(textById('call-direction')).toBe('Gọi ra');
    expect(has('call-open-contact')).toBe(false);
    expect(has('call-open-appointment')).toBe(false);
    expect(has('call-transcript')).toBe(false);
  });
  it('chưa đồng ý ghi âm khi recording_consent = 0', async () => {
    await openCalls();
    await press('call-3');
    await flush(40);
    expect(textById('call-consent')).toContain('chưa đồng ý');
  });
  it('bấm liên hệ → chi tiết liên hệ M3 đúng id', async () => {
    await openCalls();
    await press('call-5');
    await flush(40);
    await press('call-open-contact');
    await flush(40);
    expect(log.some((r) => r.path === '/api/contacts/7')).toBe(true);
    expect(text()).toContain('Lê Văn Cường');
  });
  it('bấm lịch hẹn → chi tiết lịch hẹn M5 đúng id', async () => {
    await openCalls();
    await press('call-5');
    await flush(40);
    await press('call-open-appointment');
    await flush(40);
    expect(log.some((r) => r.path === '/api/appointments/9')).toBe(true);
    expect(text()).toContain('Hẹn xem nhà');
  });
  it('không hiện thời lượng, không nút ghi/phát âm thanh', async () => {
    await openCalls();
    await press('call-5');
    await flush(40);
    expect(text()).not.toMatch(/Thời lượng|phút|giây|Phát|Nghe lại|Tải ghi âm/);
    expect(log.every((r) => r.method === 'GET')).toBe(true);
  });
  it('404 → "Không tìm thấy cuộc gọi." + Thử lại', async () => {
    await openCalls();
    calls = calls.filter((c) => c.id !== 5);
    await press('call-5');
    await flush(40);
    expect(text()).toContain('Không tìm thấy cuộc gọi.');
    expect(has('call-retry')).toBe(true);
  });
  it('401 ở chi tiết → về đăng nhập + xóa token', async () => {
    await openCalls();
    handler = (r) => (r.path === '/api/retell/calls/5' ? { status: 401, body: { error: 'Chưa đăng nhập.' } } : fakeServer(r));
    await press('call-5');
    await flush(40);
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(text()).toContain('Đăng nhập');
  });
});

describe('formatLosAngeles (UTC → giờ Los Angeles)', () => {
  it('mùa đông PST (UTC-8)', () => {
    expect(formatLosAngeles('2026-12-09 18:30:00')).toBe('10:30 09/12/2026');
  });
  it('mùa hè PDT (UTC-7)', () => {
    expect(formatLosAngeles('2026-07-04 18:30:00')).toBe('11:30 04/07/2026');
  });
  it('qua nửa đêm: lùi sang ngày hôm trước', () => {
    expect(formatLosAngeles('2026-12-09 03:15:00')).toBe('19:15 08/12/2026');
    expect(formatLosAngeles('2027-01-01 02:00:00')).toBe('18:00 31/12/2026');
  });
  it('biên DST 2026: 8/3 (PST→PDT lúc 10:00 UTC) và 1/11 (PDT→PST lúc 09:00 UTC)', () => {
    expect(formatLosAngeles('2026-03-08 09:59:00')).toBe('01:59 08/03/2026'); // còn PST
    expect(formatLosAngeles('2026-03-08 10:00:00')).toBe('03:00 08/03/2026'); // nhảy sang PDT
    expect(formatLosAngeles('2026-11-01 08:59:00')).toBe('01:59 01/11/2026'); // còn PDT
    expect(formatLosAngeles('2026-11-01 09:00:00')).toBe('01:00 01/11/2026'); // về PST
  });
  it('00:xx hiện 00:xx (không "24:xx"); sai dạng → trả nguyên chuỗi', () => {
    expect(formatLosAngeles('2026-12-09 08:05:00')).toBe('00:05 09/12/2026');
    expect(formatLosAngeles('không phải ngày')).toBe('không phải ngày');
    expect(formatLosAngeles(null)).toBe('');
  });
});

// QC M6 bổ sung (commit riêng của QC): các đường lỗi chính chưa được bao phủ trong suite maker.
describe('QC M6 bổ sung', () => {
  it('Q1 chi tiết cuộc gọi đã bị xóa → 404 + Thử lại, khôi phục rồi Thử lại thì vào được', async () => {
    await openCalls();
    const deleted = calls.find((c) => c.id === 5)!;
    calls = calls.filter((c) => c.id !== 5);
    await press('call-5');
    await flush(40);
    expect(text()).toContain('Không tìm thấy cuộc gọi.');
    expect(has('call-retry')).toBe(true);
    calls = [deleted, ...calls];
    await press('call-retry');
    await flush(40);
    expect(textById('call-contact-name')).toBe('Lê Văn Cường');
    expect(textById('call-summary')).toBe('Khách muốn xem nhà.');
  });
  it('Q2 chi tiết nghi spam + robot hiện đúng nhãn server (cả 3 outcome ở chi tiết)', async () => {
    await openCalls();
    await press('call-3');
    await flush(40);
    expect(textById('call-outcome')).toBe('Nghi spam');
    expect(textById('call-need')).toBe('Khác');
    expect(textById('call-consent')).toContain('chưa đồng ý');
    // quay lại danh sách: unmount cây cũ rồi mount mới (test không dùng nút back của header)
    await act(async () => { tree!.unmount(); });
    tree = null;
    await openCalls();
    await press('call-4');
    await flush(40);
    expect(textById('call-outcome')).toBe('Robot – im lặng');
    expect(textById('call-need')).toBe('—');
    expect(textById('call-direction')).toBe('Gọi ra');
    expect(has('call-transcript')).toBe(false);
  });
  it('Q4 kéo làm mới danh sách gặp 401 sau khi đã có dữ liệu → về đăng nhập + xóa token', async () => {
    await openCalls();
    expect(text()).toContain('Lê Văn Cường');
    handler = (r) => (r.path === '/api/retell/calls' ? { status: 401, body: { error: 'Chưa đăng nhập.' } } : fakeServer(r));
    await act(async () => { findBy('calls-refresh', 'onRefresh').props.onRefresh(); });
    await flush(40);
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(text()).toContain('Đăng nhập');
  });
});
