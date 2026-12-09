import React from 'react';
import { textOf } from '../test-utils/text';
import { Linking } from 'react-native';
import { create, act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { API_BASE_URL, TOKEN_KEY, onUnauthorized } from '../src/api/client';
import { SEARCH_DEBOUNCE_MS } from '../src/screens/contacts/list';
import { dialable } from '../src/screens/contacts/detail';
import { LEAD_STAGES, SEGMENTS, emptyContactInput, validateContactInput } from '../src/api/contacts';
import { RootNavigator } from '../src/navigation';

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const fetchMock = jest.fn();

type Rec = { path: string; method: string; body: any; auth: string | undefined };
type Reply = { status: number; body?: unknown };
let log: Rec[] = [];
let handler: (r: Rec) => Reply;

const mk = (id: number, o: Record<string, unknown> = {}) => ({
  id, name: `Khách ${id}`, phone: '', email: '', segment: 'bao_hiem', lead_source: '', lead_stage: 'moi', tags: '', notes: '',
  custom_fields: {}, consent_sms: 0, ...o,
});

// Server giả có trạng thái, chỉ dùng trong test (không mạng thật).
let db: ReturnType<typeof mk>[] = [];
let events: Record<number, any[]> = {};
function fakeServer(r: Rec): Reply {
  const p = r.path.split('?')[0];
  if (p === '/api/auth/status') return { status: 200, body: { logged_in: true } };
  if (p === '/api/contacts' && r.method === 'GET') {
    const q = decodeURIComponent((r.path.split('?q=')[1] ?? '')).toLowerCase();
    return { status: 200, body: { contacts: db.filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q)) } };
  }
  if (p === '/api/contacts' && r.method === 'POST') {
    const c = mk(db.length + 100, r.body);
    db = [c, ...db];
    return { status: 201, body: c };
  }
  const m = p.match(/^\/api\/contacts\/(\d+)(\/timeline)?$/);
  if (m) {
    const id = Number(m[1]);
    const c = db.find((x) => x.id === id);
    if (!c) return { status: 404, body: { error: 'Không tìm thấy liên hệ.' } };
    if (m[2]) return { status: 200, body: { events: events[id] ?? [] } };
    if (r.method === 'PUT') {
      Object.assign(c, r.body);
      return { status: 200, body: c };
    }
    return { status: 200, body: c };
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
const findBy = (id: string, prop: string) => tree!.root.findAll((n: any) => n.props?.testID === id && typeof n.props[prop] === 'function')[0];
const has = (id: string) => tree!.root.findAll((n: any) => n.props?.testID === id).length > 0;
const type = async (id: string, v: string) => { await act(async () => { findBy(id, 'onChangeText').props.onChangeText(v); }); };
const press = async (id: string) => { await act(async () => { await findBy(id, 'onPress').props.onPress(); }); await flush(); };
const gets = () => log.filter((r) => r.path.startsWith('/api/contacts') && r.method === 'GET');
const lastOf = (method: string) => [...log].reverse().find((r) => r.method === method && r.path.startsWith('/api/contacts'));

beforeEach(async () => {
  store.clear();
  store.set(TOKEN_KEY, 'tok-test');
  log = [];
  db = [mk(1, { name: 'Nguyễn Văn An', phone: '0901 234 567', email: 'an@example.vn', lead_stage: 'da_hen', tags: 'vip, bhnt', notes: 'Hay gọi buổi tối', consent_sms: 1, custom_fields: { thu_nhap: '50k' } }), mk(2, { name: 'Trần Thị Bình' })];
  events = { 1: [{ id: 11, contact_id: 1, kind: 'goi_dien', body: 'Cuộc gọi đến qua AI Retell', created_at: '2026-12-01 09:00:00' }, { id: 12, contact_id: 1, kind: 'nhan_tin', body: 'Cảm ơn anh', created_at: '2026-12-02 10:00:00', from_customer: 1 }] };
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

describe('danh sách + tìm kiếm', () => {
  it('tải danh sách bằng Bearer và hiện liên hệ', async () => {
    await mount();
    const r = gets().find((x) => x.path === '/api/contacts');
    expect(r?.auth).toBe('Bearer tok-test');
    expect(text()).toContain('Nguyễn Văn An');
    expect(text()).toContain('Trần Thị Bình');
    expect(text()).toContain('Đã hẹn');
  });
  it('danh sách rỗng → trạng thái rỗng tiếng Việt', async () => {
    db = [];
    await mount();
    expect(text()).toContain('Chưa có liên hệ');
  });
  it('tìm kiếm gửi tham số q (mã hóa URL, server tìm không dấu) rồi hiện kết quả', async () => {
    await mount();
    await type('contacts-search', 'Bình');
    await flush(SEARCH_DEBOUNCE_MS + 60);
    expect(gets().some((x) => x.path === '/api/contacts?q=B%C3%ACnh')).toBe(true);
    expect(text()).toContain('Trần Thị Bình');
    expect(text()).not.toContain('Nguyễn Văn An');
  });
  it('tìm không khớp → "Không tìm thấy"; xóa ô tìm → trở lại toàn bộ danh sách', async () => {
    await mount();
    await type('contacts-search', 'zzz');
    await flush(SEARCH_DEBOUNCE_MS + 60);
    expect(text()).toContain('Không tìm thấy');
    await type('contacts-search', '');
    await flush(60);
    expect(text()).toContain('Nguyễn Văn An');
  });
  it('kết quả cũ không ghi đè kết quả mới khi gõ nhanh', async () => {
    await mount();
    let release: (() => void) | undefined;
    const slow = new Promise<void>((r) => { release = r; });
    fetchMock.mockImplementationOnce(async () => { await slow; return { status: 200, ok: true, text: async () => JSON.stringify({ contacts: [mk(9, { name: 'KẾT QUẢ CŨ' })] }) }; });
    await type('contacts-search', 'a');
    await flush(SEARCH_DEBOUNCE_MS + 30); // lần gọi chậm đang treo
    await type('contacts-search', 'Bình');
    await flush(SEARCH_DEBOUNCE_MS + 60);
    await act(async () => { release!(); });
    await flush();
    expect(text()).toContain('Trần Thị Bình');
    expect(text()).not.toContain('KẾT QUẢ CŨ');
  });
  it('kéo để làm mới gọi lại API', async () => {
    await mount();
    const before = gets().filter((x) => x.path === '/api/contacts').length;
    db = [...db, mk(3, { name: 'Lê Mới' })];
    await act(async () => { findBy('contacts-refresh', 'onRefresh').props.onRefresh(); });
    await flush();
    expect(gets().filter((x) => x.path === '/api/contacts').length).toBe(before + 1);
    expect(text()).toContain('Lê Mới');
  });
  it('lỗi 500 → thông báo lỗi tiếng Việt + Thử lại thành công', async () => {
    handler = (r) => (r.path === '/api/contacts' ? { status: 500, body: { error: 'Lỗi máy chủ nội bộ.' } } : fakeServer(r));
    await mount();
    expect(text()).toContain('Không tải được liên hệ');
    expect(text()).toContain('Lỗi máy chủ nội bộ.');
    handler = fakeServer;
    await press('contacts-retry');
    expect(text()).toContain('Nguyễn Văn An');
  });
  it('mất mạng → thông báo kết nối tiếng Việt', async () => {
    await mount();
    fetchMock.mockImplementationOnce(async () => { throw new TypeError('Network request failed'); });
    await act(async () => { findBy('contacts-refresh', 'onRefresh').props.onRefresh(); });
    await flush();
    expect(text()).toContain('Không kết nối được máy chủ');
    expect(text()).toContain('Nguyễn Văn An'); // vẫn giữ dữ liệu đã tải, chỉ báo lỗi
  });
  it('401 khi tải danh sách → xóa token + về màn đăng nhập', async () => {
    handler = (r) => (r.path === '/api/contacts' ? { status: 401, body: { error: 'Chưa đăng nhập.' } } : fakeServer(r));
    await mount();
    expect(has('login-submit')).toBe(true);
    expect(store.has(TOKEN_KEY)).toBe(false);
  });
});

describe('chi tiết + timeline', () => {
  it('bấm liên hệ → chi tiết đầy đủ + timeline theo thứ tự server trả', async () => {
    await mount();
    await press('contact-1');
    expect(lastOf('GET')?.path).toBe('/api/contacts/1/timeline');
    const t = text();
    for (const s of ['Nguyễn Văn An', '0901 234 567', 'an@example.vn', 'vip, bhnt', 'Hay gọi buổi tối', 'thu_nhap', '50k', 'Cuộc gọi đến qua AI Retell', 'Khách gửi', 'Lịch sử giao tiếp']) expect(t).toContain(s);
    expect(t).toContain('Gọi điện');
  });
  it('nút gọi / nhắn / email dùng Linking tel: sms: mailto:', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
    await mount();
    await press('contact-1');
    await press('action-call');
    await press('action-sms');
    await press('action-email');
    expect(open.mock.calls.map((c) => c[0])).toEqual(['tel:0901234567', 'sms:0901234567', 'mailto:an@example.vn']);
  });
  it('liên hệ không có SĐT/email → không hiện nút; timeline rỗng có thông báo', async () => {
    await mount();
    await press('contact-2');
    expect(has('action-call')).toBe(false);
    expect(has('action-sms')).toBe(false);
    expect(has('action-email')).toBe(false);
    expect(has('timeline-empty')).toBe(true);
  });
  it('chỉ có email → chỉ nút email', async () => {
    db = [mk(5, { name: 'Chỉ Email', email: 'x@y.vn' })];
    await mount();
    await press('contact-5');
    expect(has('action-email')).toBe(true);
    expect(has('action-call')).toBe(false);
  });
  it('timeline lỗi 500 → vẫn hiện thông tin liên hệ + báo lỗi riêng', async () => {
    handler = (r) => (r.path.endsWith('/timeline') ? { status: 500, body: { error: 'Lỗi máy chủ nội bộ.' } } : fakeServer(r));
    await mount();
    await press('contact-1');
    expect(text()).toContain('Nguyễn Văn An');
    expect(has('timeline-error')).toBe(true);
  });
  it('chi tiết 404 → thông báo lỗi tiếng Việt từ server', async () => {
    await mount();
    db = db.filter((c) => c.id !== 2);
    await press('contact-2');
    expect(text()).toContain('Không tìm thấy');
  });
  it('401 ở chi tiết → về đăng nhập', async () => {
    await mount();
    handler = (r) => (r.path === '/api/contacts/1' ? { status: 401 } : fakeServer(r));
    await press('contact-1');
    expect(has('login-submit')).toBe(true);
  });
});

describe('thêm liên hệ', () => {
  it('thiếu tên → lỗi tiếng Việt, không gọi POST', async () => {
    await mount();
    await press('contacts-add');
    await press('form-submit');
    expect(text()).toContain('Vui lòng nhập tên liên hệ.');
    expect(lastOf('POST')).toBeUndefined();
  });
  it('email sai → lỗi tiếng Việt, không gọi POST', async () => {
    await mount();
    await press('contacts-add');
    await type('f-name', 'Ai Đó');
    await type('f-email', 'khong-hop-le');
    await press('form-submit');
    expect(text()).toContain('Địa chỉ email không hợp lệ.');
    expect(lastOf('POST')).toBeUndefined();
  });
  it('hợp lệ → POST đúng field/enum, quay lại danh sách có liên hệ mới', async () => {
    await mount();
    await press('contacts-add');
    await type('f-name', '  Phạm Mới ');
    await type('f-phone', '0912345678');
    await type('f-email', 'moi@example.vn');
    await press('seg-ca_hai');
    await press('stage-dang_lien_he');
    await type('f-source', 'Facebook');
    await type('f-tags', 'vip');
    await type('f-notes', 'Ghi chú thử');
    await act(async () => { findBy('f-consent', 'onValueChange').props.onValueChange(true); });
    await press('form-submit');
    const post = lastOf('POST')!;
    expect(post.auth).toBe('Bearer tok-test');
    expect(post.body).toEqual({ name: 'Phạm Mới', phone: '0912345678', email: 'moi@example.vn', segment: 'ca_hai', lead_source: 'Facebook', lead_stage: 'dang_lien_he', tags: 'vip', notes: 'Ghi chú thử', consent_sms: 1 });
    expect(has('form-submit')).toBe(false); // đã quay lại
    expect(text()).toContain('Phạm Mới'); // danh sách đã cập nhật
  });
  it('server trả 400 → hiện đúng message server, ở lại form', async () => {
    handler = (r) => (r.method === 'POST' ? { status: 400, body: { error: 'Giai đoạn lead không hợp lệ.' } } : fakeServer(r));
    await mount();
    await press('contacts-add');
    await type('f-name', 'Ai Đó');
    await press('form-submit');
    expect(text()).toContain('Giai đoạn lead không hợp lệ.');
    expect(has('form-submit')).toBe(true);
  });
  it('server 500 → thông báo lỗi, ở lại form, nhập liệu còn nguyên', async () => {
    handler = (r) => (r.method === 'POST' ? { status: 500, body: { error: 'Lỗi máy chủ nội bộ.' } } : fakeServer(r));
    await mount();
    await press('contacts-add');
    await type('f-name', 'Giữ Nguyên');
    await press('form-submit');
    expect(text()).toContain('Lỗi máy chủ nội bộ.');
    expect(findBy('f-name', 'onChangeText').props.value).toBe('Giữ Nguyên');
  });
  it('401 khi lưu → về đăng nhập', async () => {
    handler = (r) => (r.method === 'POST' ? { status: 401 } : fakeServer(r));
    await mount();
    await press('contacts-add');
    await type('f-name', 'Ai Đó');
    await press('form-submit');
    expect(has('login-submit')).toBe(true);
    expect(store.has(TOKEN_KEY)).toBe(false);
  });
});

describe('sửa liên hệ', () => {
  it('form điền sẵn → PUT đúng → chi tiết + danh sách cập nhật', async () => {
    await mount();
    await press('contact-1');
    await press('detail-edit');
    expect(findBy('f-name', 'onChangeText').props.value).toBe('Nguyễn Văn An');
    expect(findBy('f-email', 'onChangeText').props.value).toBe('an@example.vn');
    expect(findBy('f-consent', 'onValueChange').props.value).toBe(true);
    await type('f-name', 'Nguyễn Văn Anh');
    await press('stage-da_chot');
    await press('form-submit');
    const put = lastOf('PUT')!;
    expect(put.path).toBe('/api/contacts/1');
    expect(put.body.name).toBe('Nguyễn Văn Anh');
    expect(put.body.lead_stage).toBe('da_chot');
    expect(put.body.custom_fields).toBeUndefined();
    expect(put.body.consent_sms).toBe(1);
    expect(has('detail-name')).toBe(true);
    expect(text()).toContain('Nguyễn Văn Anh');
    expect(text()).toContain('Đã chốt');
  });
  it('xóa tên rồi lưu → lỗi, không PUT', async () => {
    await mount();
    await press('contact-1');
    await press('detail-edit');
    await type('f-name', '   ');
    await press('form-submit');
    expect(text()).toContain('Vui lòng nhập tên liên hệ.');
    expect(lastOf('PUT')).toBeUndefined();
  });
  it('PUT 400 hiện message server', async () => {
    handler = (r) => (r.method === 'PUT' ? { status: 400, body: { error: 'Địa chỉ email không hợp lệ.' } } : fakeServer(r));
    await mount();
    await press('contact-1');
    await press('detail-edit');
    await press('form-submit');
    expect(text()).toContain('Địa chỉ email không hợp lệ.');
  });
});

describe('hàm thuần', () => {
  it('validateContactInput khớp luật server', () => {
    expect(validateContactInput(emptyContactInput()).name).toBe('Vui lòng nhập tên liên hệ.');
    const ok = { ...emptyContactInput(), name: 'A' };
    expect(validateContactInput(ok)).toEqual({});
    expect(validateContactInput({ ...ok, email: 'a@b' }).email).toBe('Địa chỉ email không hợp lệ.');
    expect(validateContactInput({ ...ok, email: 'a@b.vn' })).toEqual({});
    expect(validateContactInput({ ...ok, segment: 'khac' }).segment).toContain('Mảng không hợp lệ');
    expect(validateContactInput({ ...ok, lead_stage: '' }).lead_stage).toBe('Giai đoạn lead không hợp lệ.');
  });
  it('enum khớp server (3 mảng, 9 giai đoạn)', () => {
    expect(SEGMENTS.map((s) => s.id)).toEqual(['bao_hiem', 'bat_dong_san', 'ca_hai']);
    expect(LEAD_STAGES.map((s) => s.id)).toEqual(['moi', 'dang_lien_he', 'da_noi_chuyen', 'da_hen', 'da_gap', 'dang_nuoi', 'tu_choi', 'da_chot', 'khong_lam_viec']);
  });
  it('dialable giữ + và chữ số', () => {
    expect(dialable('+84 (90) 123-4567')).toBe('+84901234567');
    expect(dialable('0901 234 567')).toBe('0901234567');
  });
});
