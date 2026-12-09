import React from 'react';
import { textOf } from '../test-utils/text';
import { create, act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { API_BASE_URL, TOKEN_KEY, onUnauthorized } from '../src/api/client';
import { groupByStage } from '../src/screens/pipeline/board';
import { formatUSD } from '../src/utils/money';
import { formatDate } from '../src/utils/date';
import { parseModules } from '../src/api/auth';
import { RootNavigator } from '../src/navigation';

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const fetchMock = jest.fn();

type Rec = { path: string; method: string; body: any; auth: string | undefined };
type Reply = { status: number; body?: unknown };
let log: Rec[] = [];
let handler: (r: Rec) => Reply;

const INS = [{ id: 'tu_van', label: 'Tư vấn' }, { id: 'de_xuat', label: 'Đề xuất' }, { id: 'da_ky', label: 'Đã ký', terminal: true }];
const RE_MUA = [{ id: 'tim_nha', label: 'Tìm nhà' }, { id: 'dong_cua', label: 'Đóng cửa', terminal: true }];
const RE_BAN = [{ id: 'niem_yet', label: 'Niêm yết' }, { id: 'da_ban', label: 'Đã bán', terminal: true }];
const mkDeal = (id: number, o: Record<string, unknown> = {}) => ({
  id, contact_id: 1, contact_name: 'Nguyễn Văn An', title: `Deal ${id}`, stage: 'tu_van', value: 0, expected_date: '', notes: '',
  pipeline: 'bao_hiem', side: '', commission: 0, created_at: '2026-12-01 08:00:00', updated_at: '2026-12-02 09:30:00', ...o,
});

let deals: ReturnType<typeof mkDeal>[] = [];
let modules: Record<string, boolean> | undefined;
// Server giả có trạng thái, chỉ dùng trong test (không mạng thật).
function fakeServer(r: Rec): Reply {
  const p = r.path.split('?')[0];
  if (p === '/api/auth/status') return { status: 200, body: { logged_in: true, ...(modules ? { modules } : {}) } };
  if (p === '/api/insurance-stages') return { status: 200, body: { stages: INS } };
  if (p === '/api/realestate-stages') return { status: 200, body: { side: 'x', stages: r.path.includes('side=ban') ? RE_BAN : RE_MUA } };
  if (p === '/api/contacts') return { status: 200, body: { contacts: [] } };
  if (p === '/api/contacts/2') return { status: 200, body: { id: 2, name: 'Trần Thị Bình', phone: '', email: '', segment: 'bao_hiem', lead_source: '', lead_stage: 'moi', tags: '', notes: '', custom_fields: {}, consent_sms: 0 } };
  if (p === '/api/contacts/2/timeline') return { status: 200, body: { events: [] } };
  if (p === '/api/deals') return { status: 200, body: { deals } };
  const m = p.match(/^\/api\/deals\/(\d+)$/);
  if (m) {
    const d = deals.find((x) => x.id === Number(m[1]));
    if (!d) return { status: 404, body: { error: 'Không tìm thấy deal.' } };
    if (r.method === 'PUT') {
      const stages = d.pipeline === 'bat_dong_san' ? (d.side === 'ban' ? RE_BAN : RE_MUA) : INS;
      if (!stages.some((s) => s.id === r.body.stage)) return { status: 400, body: { error: 'Giai đoạn pipeline không hợp lệ.' } };
      Object.assign(d, r.body);
    }
    return { status: 200, body: d };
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
const dealGets = () => log.filter((r) => r.path === '/api/deals' && r.method === 'GET');

async function openPipeline() {
  await mount();
  // Tab bar: đi từ chữ "Pipeline" của nhãn tab lên phần tử bấm được gần nhất.
  const label = tree!.root.findAll((n: any) => typeof n.type === 'string' && textOf(n.props.children) === 'Pipeline' && !n.props.testID)[0];
  let tab: any = label;
  while (tab && typeof tab.props.onPress !== 'function') tab = tab.parent;
  await act(async () => { tab.props.onPress(); });
  await flush(40);
}

beforeEach(() => {
  store.clear();
  store.set(TOKEN_KEY, 'tok-test');
  log = [];
  deals = [
    mkDeal(1, { title: 'Gói sức khỏe An', stage: 'tu_van', value: 1500 }),
    mkDeal(2, { title: 'Bảo hiểm nhân thọ Bình', stage: 'da_ky', value: 850000.4, contact_id: 2, contact_name: 'Trần Thị Bình' }),
    mkDeal(3, { title: 'Mua nhà Q7', stage: 'tim_nha', pipeline: 'bat_dong_san', side: 'mua', value: 850000, commission: 25500, expected_date: '2027-01-15', notes: 'Cần trường học gần' }),
    mkDeal(4, { title: 'Bán nhà Gò Vấp', stage: 'niem_yet', pipeline: 'bat_dong_san', side: 'ban', value: 1200000 }),
  ];
  modules = { bao_hiem: true, bat_dong_san: true };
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

describe('board', () => {
  it('tải bằng Bearer; nhóm deal theo giai đoạn đúng thứ tự server, kèm số lượng', async () => {
    await openPipeline();
    expect(dealGets()[0]?.auth).toBe('Bearer tok-test');
    expect(has('board-bao_hiem')).toBe(true);
    expect(text()).toContain('Gói sức khỏe An');
    const order = ['stage-bao_hiem-tu_van', 'stage-bao_hiem-de_xuat', 'stage-bao_hiem-da_ky'];
    const ids = tree!.root.findAll((n: any) => order.includes(n.props?.testID) && typeof n.type === 'string').map((n: any) => n.props.testID);
    expect(ids).toEqual(order);
    expect(textById('count-bao_hiem-tu_van')).toBe('1');
    expect(textById('count-bao_hiem-de_xuat')).toBe('0');
    expect(textById('count-bao_hiem-da_ky')).toBe('1');
  });
  it('card deal hiện tên, khách, tiền Mỹ, ngày cập nhật', async () => {
    await openPipeline();
    expect(text()).toContain('$1,500');
    expect(text()).toContain('$850,000');
    expect(text()).toContain('Trần Thị Bình');
    expect(text()).toContain('02/12/2026');
  });
  it('module BĐS bật: board BĐS phía Mua; chuyển Bán thì đổi giai đoạn + deal', async () => {
    await openPipeline();
    expect(has('board-bat_dong_san-mua')).toBe(true);
    expect(text()).toContain('Mua nhà Q7');
    expect(text()).not.toContain('Bán nhà Gò Vấp');
    await press('side-ban');
    expect(has('board-bat_dong_san-ban')).toBe(true);
    expect(text()).toContain('Bán nhà Gò Vấp');
    expect(text()).toContain('Niêm yết');
    expect(text()).not.toContain('Mua nhà Q7');
  });
  it('module BĐS tắt + không có deal BĐS → không có chữ/mục BĐS nào, không gọi realestate-stages', async () => {
    modules = { bao_hiem: true, bat_dong_san: false };
    deals = deals.filter((d) => d.pipeline === 'bao_hiem');
    await openPipeline();
    expect(text()).not.toContain('Bất động sản');
    expect(has('side-mua')).toBe(false);
    expect(log.some((r) => r.path.startsWith('/api/realestate-stages'))).toBe(false);
    expect(text()).toContain('Gói sức khỏe An');
  });
  it('module BĐS tắt nhưng còn deal BĐS cũ → vẫn xem được (kèm ghi chú đang tắt)', async () => {
    modules = { bao_hiem: true, bat_dong_san: false };
    await openPipeline();
    expect(has('re-off-hint')).toBe(true);
    expect(text()).toContain('Mua nhà Q7');
  });
  it('status không trả modules (DB cũ) → mặc định cả hai bật', async () => {
    modules = undefined;
    await openPipeline();
    expect(has('board-bat_dong_san-mua')).toBe(true);
  });
  it('không có deal nào → vẫn hiện các cột giai đoạn trống', async () => {
    deals = [];
    await openPipeline();
    expect(text()).toContain('Tư vấn');
    expect(text()).toContain('Trống');
  });
  it('kéo làm mới tải lại deal', async () => {
    await openPipeline();
    const n = dealGets().length;
    await act(async () => { findBy('pipeline-refresh', 'onRefresh').props.onRefresh(); });
    await flush(40);
    expect(dealGets().length).toBe(n + 1);
  });
  it('lỗi 500 lần đầu → thông báo + Thử lại tải được', async () => {
    let fail = true;
    handler = (r) => (fail && r.path === '/api/deals' ? { status: 500, body: { error: 'Máy chủ đang bận.' } } : fakeServer(r));
    await openPipeline();
    expect(text()).toContain('Không tải được pipeline');
    fail = false;
    await press('pipeline-retry');
    expect(text()).toContain('Gói sức khỏe An');
  });
  it('làm mới lỗi khi đã có dữ liệu → giữ dữ liệu cũ + banner', async () => {
    await openPipeline();
    handler = (r) => (r.path === '/api/deals' ? { status: 500, body: { error: 'Lỗi tạm thời.' } } : fakeServer(r));
    await act(async () => { findBy('pipeline-refresh', 'onRefresh').props.onRefresh(); });
    await flush(40);
    expect(has('pipeline-error-banner')).toBe(true);
    expect(text()).toContain('Gói sức khỏe An');
  });
  it('401 → về đăng nhập + xóa token', async () => {
    handler = (r) => (r.path === '/api/deals' ? { status: 401, body: { error: 'Chưa đăng nhập.' } } : fakeServer(r));
    await openPipeline();
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(text()).toContain('Đăng nhập');
  });
});

describe('chi tiết deal + đổi giai đoạn', () => {
  const openDeal = async (id: number) => {
    await openPipeline();
    if (id === 4) await press('side-ban');
    await press(`deal-${id}`);
    await flush(40);
  };
  it('hiện đủ thông tin deal BĐS (tiền Mỹ, hoa hồng, ngày dự kiến, ghi chú, phía)', async () => {
    await openDeal(3);
    expect(textById('deal-title')).toBe('Mua nhà Q7');
    expect(text()).toContain('$850,000');
    expect(text()).toContain('$25,500');
    expect(text()).toContain('15/01/2027');
    expect(text()).toContain('Cần trường học gần');
    expect(text()).toMatch(/Bất động sản\s+·\s+Mua/);
    expect(log.some((r) => r.path === '/api/deals/3')).toBe(true);
    expect(log.some((r) => r.path === '/api/realestate-stages?side=mua')).toBe(true);
  });
  it('đổi giai đoạn: PUT chỉ gửi {stage}, màn hình cập nhật, board tải lại', async () => {
    await openDeal(1);
    const before = dealGets().length;
    await press('stage-opt-de_xuat');
    const put = log.find((r) => r.method === 'PUT');
    expect(put?.path).toBe('/api/deals/1');
    expect(put?.body).toEqual({ stage: 'de_xuat' });
    expect(put?.auth).toBe('Bearer tok-test');
    expect(textById('deal-stage')).toBe('Đề xuất');
    expect(dealGets().length).toBeGreaterThan(before);
  });
  it('bấm giai đoạn hiện tại không gọi PUT', async () => {
    await openDeal(1);
    await press('stage-opt-tu_van');
    expect(log.some((r) => r.method === 'PUT')).toBe(false);
  });
  it('server từ chối (400) → hiện đúng message, giai đoạn không đổi', async () => {
    await openDeal(1);
    const base = handler;
    handler = (r) => (r.method === 'PUT' ? { status: 400, body: { error: 'Giai đoạn pipeline không hợp lệ.' } } : base(r));
    await press('stage-opt-da_ky');
    expect(textById('stage-error')).toBe('Giai đoạn pipeline không hợp lệ.');
    expect(textById('deal-stage')).toBe('Tư vấn');
  });
  it('đổi stage gặp lỗi máy chủ (500) → báo lỗi, ở lại màn hình, giai đoạn cũ còn nguyên; thử lại thành công (QC M4 bổ sung)', async () => {
    await openDeal(1);
    const base = handler;
    handler = (r) => (r.method === 'PUT' ? { status: 500, body: { error: 'Máy chủ đang bận.' } } : base(r));
    await press('stage-opt-de_xuat');
    expect(textById('stage-error')).toBe('Máy chủ đang bận.');
    expect(textById('deal-stage')).toBe('Tư vấn');
    expect(textById('deal-title')).toBe('Gói sức khỏe An');
    handler = base;
    await press('stage-opt-de_xuat');
    expect(textById('deal-stage')).toBe('Đề xuất');
  });
  it('deal BĐS bán dùng giai đoạn phía bán', async () => {
    await openDeal(4);
    expect(has('stage-opt-da_ban')).toBe(true);
    expect(has('stage-opt-dong_cua')).toBe(false);
  });
  it('"Xem liên hệ" mở chi tiết liên hệ (M3)', async () => {
    await openDeal(2);
    await press('deal-open-contact');
    expect(log.some((r) => r.path === '/api/contacts/2')).toBe(true);
    expect(text()).toContain('Trần Thị Bình');
  });
  it('deal 404 → báo lỗi + Thử lại', async () => {
    await openPipeline();
    deals = deals.filter((d) => d.id !== 1);
    await press('deal-1');
    await flush(40);
    expect(text()).toContain('Không tìm thấy deal.');
    expect(has('deal-retry')).toBe(true);
  });
  it('401 khi đổi giai đoạn → về đăng nhập + xóa token', async () => {
    await openDeal(1);
    const base = handler;
    handler = (r) => (r.method === 'PUT' ? { status: 401, body: { error: 'Chưa đăng nhập.' } } : base(r));
    await press('stage-opt-de_xuat');
    expect(store.has(TOKEN_KEY)).toBe(false);
  });
});

describe('hàm thuần', () => {
  it('formatUSD: en-US, làm tròn, rỗng → $0', () => {
    expect(formatUSD(850000)).toBe('$850,000');
    expect(formatUSD(1234567.6)).toBe('$1,234,568');
    expect(formatUSD('1500')).toBe('$1,500');
    expect(formatUSD(0)).toBe('$0');
    expect(formatUSD(null)).toBe('$0');
    expect(formatUSD('abc')).toBe('$0');
  });
  it('formatDate: YYYY-MM-DD[ HH:MM:SS] → DD/MM/YYYY', () => {
    expect(formatDate('2026-12-02 09:30:00')).toBe('02/12/2026');
    expect(formatDate('2027-01-15')).toBe('15/01/2027');
    expect(formatDate('')).toBe('');
    expect(formatDate(undefined)).toBe('');
  });
  it('groupByStage: giữ thứ tự, giai đoạn trống = 0, giai đoạn lạ → "Khác"', () => {
    const g = groupByStage(INS, [mkDeal(1), mkDeal(2, { stage: 'la' })] as any);
    expect(g.map((x) => x.deals.length)).toEqual([1, 0, 0, 1]);
    expect(g[3].stage.label).toBe('Khác');
  });
  it('parseModules: bao_hiem luôn bật; thiếu bat_dong_san → bật', () => {
    expect(parseModules(undefined)).toEqual({ bao_hiem: true, bat_dong_san: true });
    expect(parseModules({ bao_hiem: false, bat_dong_san: false })).toEqual({ bao_hiem: true, bat_dong_san: false });
    expect(parseModules({})).toEqual({ bao_hiem: true, bat_dong_san: true });
  });
});
