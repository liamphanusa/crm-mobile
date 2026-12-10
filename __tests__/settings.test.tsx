import React from 'react';
import { create, act } from 'react-test-renderer';
import { Alert, AppState, Linking, StyleSheet } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { textOf } from '../test-utils/text';
import { API_BASE_URL, TOKEN_KEY, onUnauthorized } from '../src/api/client';
import { AuthContext } from '../src/auth/AuthContext';
import { SettingsScreen, validateForm, visibleTypes } from '../src/screens/settings';
import { byteLengthOfBase64, mimeFromBase64, prepareLogo } from '../src/settings/logo';
import { KEY_ASKED } from '../src/push/push';

const mockNavigate = jest.fn();
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { eas: { projectId: 'test-project-id' } } } },
}));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const fetchMock = jest.fn();
const getPerm = Notifications.getPermissionsAsync as unknown as jest.Mock;
const reqPerm = Notifications.requestPermissionsAsync as unknown as jest.Mock;
const picker = ImagePicker.launchImageLibraryAsync as unknown as jest.Mock;

type Rec = { path: string; method: string; body: any };
type Reply = { status: number; body?: unknown };
let log: Rec[] = [];
let settingsReply: Reply;
let putReply: (r: Rec) => Reply;
let logoPostReply: (r: Rec) => Reply;
let logoDeleteReply: Reply;
let statusReply: Reply;
let billingReply: Reply;
let signOut: jest.Mock;

const TYPES = [
  { id: 'tu_van_bao_hiem', label: 'Tư vấn bảo hiểm' },
  { id: 'xem_nha', label: 'Xem nhà' },
];
const mkSettings = (o: Record<string, unknown> = {}) => ({
  business_name: 'Công ty ABC', display_name: 'ABC Bảo hiểm', contact_email: 'lienhe@abc.vn', contact_phone: '0901234567',
  notify_email: 'nhan@abc.vn', booking_open_hour: 8, booking_close_hour: 18, slot_min: 30,
  appointment_types_enabled: ['tu_van_bao_hiem', 'xem_nha'], timezone: 'America/Los_Angeles',
  modules: { bao_hiem: true, bat_dong_san: true }, logo_url: null, ...o,
});
const ok = (settings = mkSettings()) => ({ status: 200, body: { tenant: 'abc', settings, types: TYPES } });
const billingBody = (o: Record<string, unknown> = {}) => ({
  tenant: 'abc', stripe_configured: true, has_customer: false,
  billing: { status: 'trial', blocked: false, reason: null, banner: false, trial_days_left: 5, grace_days_left: null, grace_ends_at: '', trial_ends_at: '2026-12-14', ...o },
});

function server(r: Rec): Reply {
  if (r.path === '/api/settings' && r.method === 'GET') return settingsReply;
  if (r.path === '/api/settings' && r.method === 'PUT') return putReply(r);
  if (r.path === '/api/settings/logo' && r.method === 'POST') return logoPostReply(r);
  if (r.path === '/api/settings/logo' && r.method === 'DELETE') return logoDeleteReply;
  if (r.path === '/api/auth/status') return statusReply;
  if (r.path === '/api/billing/status') return billingReply;
  if (r.path === '/api/push/register') return { status: 200, body: { ok: true } };
  return { status: 404, body: { error: 'Không tìm thấy đường dẫn API.' } };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let tree: any = null;
const flush = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function mount() {
  await act(async () => {
    tree = create(<AuthContext.Provider value={{ state: 'authed', signedIn: () => {}, signOut }}><SettingsScreen /></AuthContext.Provider>);
  });
  await flush();
}
const text = () => textOf(tree!.toJSON());
const byId = (id: string) => tree!.root.findAll((n: any) => n.props?.testID === id);
const has = (id: string) => byId(id).length > 0;
const host = (id: string) => byId(id).filter((n: any) => typeof n.type === 'string')[0];
const findPress = (id: string) => byId(id).filter((n: any) => typeof n.props.onPress === 'function')[0];
const press = async (id: string) => { await act(async () => { await findPress(id).props.onPress(); }); await flush(); };
const typeInto = async (id: string, v: string) => { await act(async () => { byId(id).filter((n: any) => typeof n.props.onChangeText === 'function')[0].props.onChangeText(v); }); };
const valueOf = (id: string) => byId(id).filter((n: any) => typeof n.props.onChangeText === 'function')[0].props.value;
const toggle = async (id: string, v: boolean) => { await act(async () => { byId(id).filter((n: any) => typeof n.props.onValueChange === 'function')[0].props.onValueChange(v); }); };
const reqs = (path: string, method?: string) => log.filter((r) => r.path === path && (!method || r.method === method));

const b64 = (bytes: number[], pad = 0) => Buffer.from([...bytes, ...new Array(pad).fill(0)]).toString('base64');
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPG = [0xff, 0xd8, 0xff, 0xe0];
const GIF = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61];
const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50];
const BMP = [0x42, 0x4d, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const PNG_B64 = b64(PNG, 40);

beforeEach(() => {
  store.clear();
  store.set(TOKEN_KEY, 'tok-test');
  log = [];
  settingsReply = ok();
  putReply = (r) => ok(mkSettings({ ...r.body }));
  logoPostReply = () => ({ status: 200, body: { tenant: 'abc', logo_url: '/api/logo?tenant=abc' } });
  logoDeleteReply = { status: 200, body: { tenant: 'abc', logo_url: null } };
  statusReply = { status: 200, body: { logged_in: true, email: 'chu@abc.vn', tenant: 'abc', modules: { bao_hiem: true, bat_dong_san: true } } };
  billingReply = { status: 200, body: billingBody() };
  signOut = jest.fn(async () => {});
  mockNavigate.mockClear();
  getPerm.mockReset(); getPerm.mockResolvedValue({ granted: true, canAskAgain: true });
  reqPerm.mockReset(); reqPerm.mockResolvedValue({ granted: true, canAskAgain: true });
  picker.mockReset(); picker.mockResolvedValue({ canceled: true, assets: null });
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: any) => {
    const path = String(url).replace(API_BASE_URL, '');
    const rec: Rec = { path, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body) : undefined };
    log.push(rec);
    const r = server(rec);
    return { ok: r.status < 400, status: r.status, text: async () => (r.body === undefined ? '' : JSON.stringify(r.body)) };
  });
  (globalThis as any).fetch = fetchMock;
  onUnauthorized(null);
});
afterEach(async () => {
  onUnauthorized(null);
  jest.restoreAllMocks();
  if (tree) { act(() => tree.unmount()); tree = null; }
  await AsyncStorage.clear();
});

describe('§1 tài khoản + gói', () => {
  it('hiện email đăng nhập, tên business, trạng thái gói (dùng lại logic M7)', async () => {
    await mount();
    expect(text()).toContain('chu@abc.vn');
    expect(text()).toContain('ABC Bảo hiểm');
    expect(text()).toContain('Dùng thử — còn 5 ngày');
    expect(text()).toContain('$9.99/tháng');
    expect(reqs('/api/auth/status')).toHaveLength(1);
    expect(reqs('/api/billing/status')).toHaveLength(1);
  });
  it.each([
    ['active', { status: 'active', trial_days_left: null }, 'Đang hoạt động'],
    ['past_due', { status: 'past_due', trial_days_left: null, grace_days_left: 3 }, 'Quá hạn thanh toán'],
    ['hết trial', { blocked: true, trial_days_left: -1 }, 'Dùng thử đã hết hạn'],
  ])('gói %s', async (_n, o, title) => {
    billingReply = { status: 200, body: billingBody(o as Record<string, unknown>) };
    await mount();
    expect(text()).toContain(title);
  });
  it('không tải được gói / auth status → vẫn dùng được màn cài đặt', async () => {
    billingReply = { status: 500, body: { error: 'x' } };
    statusReply = { status: 500, body: { error: 'x' } };
    await mount();
    expect(text()).toContain('Không tải được thông tin gói.');
    expect(has('save-settings')).toBe(true);
    expect(has('account-email')).toBe(false);
  });
  it('nút Gói & thanh toán → màn Billing (M7 giữ nguyên)', async () => {
    await mount();
    await press('open-billing');
    expect(mockNavigate).toHaveBeenCalledWith('Billing');
  });
});

describe('§2 form + lưu', () => {
  it('giờ/slot/loại hẹn lấy từ server (KHÔNG hardcode 9–17)', async () => {
    await mount();
    expect(valueOf('f-open')).toBe('8');
    expect(valueOf('f-close')).toBe('18');
    expect(host('slot-30').props.accessibilityState.selected).toBe(true);
    expect(valueOf('f-display-name')).toBe('ABC Bảo hiểm');
    expect(valueOf('f-notify-email')).toBe('nhan@abc.vn');
  });
  it('lưu thành công: PUT đúng body (không timezone/modules/slug), "Đã lưu", dữ liệu cập nhật từ phản hồi', async () => {
    await mount();
    await typeInto('f-display-name', '  Tên mới  ');
    await typeInto('f-contact-phone', '0987654321');
    await typeInto('f-open', '7');
    await typeInto('f-close', '20');
    await press('slot-60');
    await toggle('type-xem_nha', false);
    await press('save-settings');
    const puts = reqs('/api/settings', 'PUT');
    expect(puts).toHaveLength(1);
    expect(puts[0].body).toEqual({
      display_name: 'Tên mới', contact_email: 'lienhe@abc.vn', contact_phone: '0987654321', notify_email: 'nhan@abc.vn',
      booking_open_hour: 7, booking_close_hour: 20, slot_min: 60, appointment_types_enabled: ['tu_van_bao_hiem'],
    });
    expect(text()).toContain('Đã lưu');
    expect(valueOf('f-display-name')).toBe('Tên mới');
    expect(text()).toContain('Tên mới'); // tiêu đề tài khoản cập nhật
  });
  it('server trả giá trị đã chuẩn hóa → form hiển thị đúng giá trị server', async () => {
    putReply = () => ok(mkSettings({ display_name: 'Server chuẩn hóa', booking_open_hour: 6 }));
    await mount();
    await press('save-settings');
    expect(valueOf('f-display-name')).toBe('Server chuẩn hóa');
    expect(valueOf('f-open')).toBe('6');
  });
  it.each([
    [400, 'Giờ mở cửa phải sớm hơn giờ đóng cửa.'],
    [400, 'Địa chỉ email không hợp lệ.'],
    [500, 'Có lỗi xảy ra. Vui lòng thử lại.'],
  ])('lỗi server %i → hiện đúng thông điệp, không mất dữ liệu đang nhập', async (st, msg) => {
    putReply = () => ({ status: st, body: st === 500 ? {} : { error: msg } });
    await mount();
    await typeInto('f-display-name', 'Đang gõ dở');
    await press('save-settings');
    expect(text()).toContain(msg);
    expect(text()).not.toContain('Đã lưu');
    expect(valueOf('f-display-name')).toBe('Đang gõ dở');
  });
  it('mất mạng → thông báo tiếng Việt, giữ dữ liệu, lưu lại được', async () => {
    await mount();
    await typeInto('f-display-name', 'Gõ dở');
    fetchMock.mockImplementationOnce(async () => { throw new TypeError('net'); });
    await press('save-settings');
    expect(text()).toContain('Không kết nối được máy chủ');
    expect(valueOf('f-display-name')).toBe('Gõ dở');
    await press('save-settings');
    expect(text()).toContain('Đã lưu');
  });
  it('401 khi lưu → xóa token, về đăng nhập (callback), không hiện lỗi, không crash', async () => {
    const un = jest.fn();
    onUnauthorized(un);
    putReply = () => ({ status: 401, body: { error: 'Chưa đăng nhập.' } });
    await mount();
    await press('save-settings');
    expect(un).toHaveBeenCalledTimes(1);
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(text()).not.toContain('Chưa đăng nhập.');
  });
  it('bấm lưu 2 lần liên tiếp → 1 PUT', async () => {
    await mount();
    await act(async () => { const p = findPress('save-settings').props.onPress(); findPress('save-settings').props.onPress(); await p; });
    await flush();
    expect(reqs('/api/settings', 'PUT')).toHaveLength(1);
  });
  it.each([
    ['f-open', 'ab', 'Giờ mở cửa phải là số nguyên.'],
    ['f-open', '23', 'Giờ mở cửa phải từ 0 đến 22.'],
    ['f-close', '0', 'Giờ đóng cửa phải từ 1 đến 23.'],
    ['f-close', '8', 'Giờ mở cửa phải sớm hơn giờ đóng cửa.'],
    ['f-contact-email', 'khong-phai-email', 'Địa chỉ email không hợp lệ.'],
    ['f-notify-email', 'sai@', 'Địa chỉ email không hợp lệ.'],
    ['f-display-name', 'x'.repeat(121), 'Tên hiển thị quá dài (tối đa 120 ký tự).'],
  ])('kiểm tra trước khi gửi %s=%s → thông điệp khớp server, không gọi mạng', async (id, v, msg) => {
    await mount();
    await typeInto(id, v);
    await press('save-settings');
    expect(text()).toContain(msg);
    expect(reqs('/api/settings', 'PUT')).toHaveLength(0);
  });
  it('xóa trống email liên hệ/notify được phép (gửi chuỗi rỗng)', async () => {
    await mount();
    await typeInto('f-notify-email', '');
    await press('save-settings');
    expect(reqs('/api/settings', 'PUT')[0].body.notify_email).toBe('');
  });
  it('tải cài đặt lỗi → màn lỗi + Thử lại + vẫn có Đăng xuất', async () => {
    settingsReply = { status: 500, body: { error: 'Lỗi máy chủ.' } };
    await mount();
    expect(has('settings-load-error')).toBe(true);
    expect(text()).toContain('Lỗi máy chủ.');
    expect(has('logout')).toBe(true);
    settingsReply = ok();
    await press('settings-retry');
    expect(has('save-settings')).toBe(true);
  });
  it('tải cài đặt 401 → về đăng nhập, không crash', async () => {
    const un = jest.fn();
    onUnauthorized(un);
    settingsReply = { status: 401, body: { error: 'x' } };
    await mount();
    expect(un).toHaveBeenCalled();
    expect(store.has(TOKEN_KEY)).toBe(false);
  });
});

describe('§2 loại hẹn theo module BĐS (F24)', () => {
  it('BĐS tắt → loại Xem nhà ẩn; chỉ còn Tư vấn bảo hiểm', async () => {
    settingsReply = ok(mkSettings({ modules: { bao_hiem: true, bat_dong_san: false } }));
    await mount();
    expect(has('type-tu_van_bao_hiem')).toBe(true);
    expect(has('type-xem_nha')).toBe(false);
    expect(text()).not.toContain('Xem nhà');
  });
  it('BĐS bật → cả 2 loại hiện, bật/tắt từng loại', async () => {
    await mount();
    expect(has('type-xem_nha')).toBe(true);
    await toggle('type-xem_nha', false);
    expect(byId('type-xem_nha').filter((n: any) => n.props.onValueChange)[0].props.value).toBe(false);
    await toggle('type-xem_nha', true);
    expect(byId('type-xem_nha').filter((n: any) => n.props.onValueChange)[0].props.value).toBe(true);
  });
  it('tắt hết loại đang hiện → báo lỗi, không gọi mạng', async () => {
    await mount();
    await toggle('type-xem_nha', false);
    await toggle('type-tu_van_bao_hiem', false);
    await press('save-settings');
    expect(text()).toContain('Phải bật ít nhất một loại hẹn.');
    expect(reqs('/api/settings', 'PUT')).toHaveLength(0);
  });
  it('BĐS tắt + xem_nha còn nằm trong danh sách lưu nhưng tư vấn tắt → vẫn báo phải bật ít nhất một loại', async () => {
    settingsReply = ok(mkSettings({ modules: { bao_hiem: true, bat_dong_san: false }, appointment_types_enabled: ['xem_nha'] }));
    await mount();
    await press('save-settings');
    expect(text()).toContain('Phải bật ít nhất một loại hẹn.');
    expect(reqs('/api/settings', 'PUT')).toHaveLength(0);
    await toggle('type-tu_van_bao_hiem', true);
    await press('save-settings');
    expect(reqs('/api/settings', 'PUT')[0].body.appointment_types_enabled).toEqual(['xem_nha', 'tu_van_bao_hiem']);
  });
  it('visibleTypes / validateForm (thuần)', () => {
    expect(visibleTypes(TYPES, { bat_dong_san: false }).map((t) => t.id)).toEqual(['tu_van_bao_hiem']);
    expect(visibleTypes(TYPES, { bat_dong_san: true }).map((t) => t.id)).toEqual(['tu_van_bao_hiem', 'xem_nha']);
    expect(visibleTypes(TYPES, undefined).map((t) => t.id)).toEqual(['tu_van_bao_hiem']);
    const f = { display_name: '', contact_email: '', contact_phone: '', notify_email: '', open: '9', close: '17', slot: 45, types: ['tu_van_bao_hiem'] };
    expect(validateForm(f, TYPES)).toEqual({ error: 'Thời lượng mỗi lượt hẹn phải là 15, 30, 60 hoặc 120 phút.' });
    expect(validateForm({ ...f, slot: 15, contact_phone: '1'.repeat(31) }, TYPES)).toEqual({ error: 'Số điện thoại quá dài (tối đa 30 ký tự).' });
  });
});

describe('§3 logo', () => {
  const asset = (base64: string, fileSize?: number) => ({ canceled: false, assets: [{ uri: 'file:///x.png', base64, fileSize }] });
  it('chưa có logo → thông báo trống; có logo → ảnh từ URL tuyệt đối của server', async () => {
    await mount();
    expect(has('logo-empty')).toBe(true);
    expect(has('logo-delete')).toBe(false);
    act(() => tree.unmount()); tree = null;
    settingsReply = ok(mkSettings({ logo_url: '/api/logo?tenant=abc' }));
    await mount();
    expect(has('logo-image')).toBe(true);
    expect(host('logo-image').props.source.uri).toBe(`${API_BASE_URL}/api/logo?tenant=abc&v=0`);
    expect(has('logo-delete')).toBe(true);
  });
  it('tải lên PNG: JSON base64 {image: data:image/png;base64,...}, hiện logo mới', async () => {
    picker.mockResolvedValue(asset(PNG_B64, 100));
    await mount();
    await press('logo-upload');
    const posts = reqs('/api/settings/logo', 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toEqual({ image: `data:image/png;base64,${PNG_B64}` });
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({ base64: true }));
    expect(text()).toContain('Đã lưu logo');
    expect(host('logo-image').props.source.uri).toBe(`${API_BASE_URL}/api/logo?tenant=abc&v=1`);
  });
  it('quá 2MB → báo lỗi tiếng Việt, KHÔNG gửi, không crash', async () => {
    const big = b64(PNG, 2 * 1024 * 1024 + 10);
    picker.mockResolvedValue(asset(big));
    await mount();
    await press('logo-upload');
    expect(text()).toContain('Ảnh quá lớn (tối đa 2 MB).');
    expect(reqs('/api/settings/logo')).toHaveLength(0);
    expect(has('logo-empty')).toBe(true);
  });
  it('fileSize > 2MB (picker báo) → báo lỗi, không gửi', async () => {
    picker.mockResolvedValue(asset(PNG_B64, 3 * 1024 * 1024));
    await mount();
    await press('logo-upload');
    expect(text()).toContain('Ảnh quá lớn (tối đa 2 MB).');
    expect(reqs('/api/settings/logo')).toHaveLength(0);
  });
  it.each([['BMP', BMP], ['HEIC', [0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]], ['text', [0x68, 0x69, 0x21, 0x21]]])(
    'sai định dạng (%s) → báo lỗi, không gửi', async (_n, bytes) => {
      picker.mockResolvedValue(asset(b64(bytes as number[], 20), 100));
      await mount();
      await press('logo-upload');
      expect(text()).toContain('Chỉ nhận PNG, JPG, GIF hoặc WebP');
      expect(reqs('/api/settings/logo')).toHaveLength(0);
    });
  it('picker không trả base64 → báo lỗi định dạng, không crash', async () => {
    picker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///x' }] });
    await mount();
    await press('logo-upload');
    expect(text()).toContain('Chỉ nhận PNG, JPG, GIF hoặc WebP');
  });
  it('hủy chọn ảnh → không làm gì', async () => {
    await mount();
    await press('logo-upload');
    expect(reqs('/api/settings/logo')).toHaveLength(0);
    expect(has('logo-notice')).toBe(false);
  });
  it('picker ném lỗi → thông báo, không crash', async () => {
    picker.mockRejectedValue(new Error('boom'));
    await mount();
    await press('logo-upload');
    expect(text()).toContain('Có lỗi xảy ra. Vui lòng thử lại.');
  });
  it('server 400 (thông điệp server) / 500 / mất mạng khi tải logo', async () => {
    picker.mockResolvedValue(asset(PNG_B64, 100));
    logoPostReply = () => ({ status: 400, body: { error: 'File không phải ảnh PNG/JPG/GIF/WebP hợp lệ.' } });
    await mount();
    await press('logo-upload');
    expect(text()).toContain('File không phải ảnh PNG/JPG/GIF/WebP hợp lệ.');
    logoPostReply = () => ({ status: 500, body: {} });
    await press('logo-upload');
    expect(text()).toContain('Có lỗi xảy ra. Vui lòng thử lại.');
    fetchMock.mockImplementationOnce(async () => { throw new TypeError('net'); });
    await press('logo-upload');
    expect(text()).toContain('Không kết nối được máy chủ');
    expect(has('logo-empty')).toBe(true);
  });
  it('401 khi tải logo → về đăng nhập', async () => {
    const un = jest.fn(); onUnauthorized(un);
    picker.mockResolvedValue(asset(PNG_B64, 100));
    logoPostReply = () => ({ status: 401, body: { error: 'x' } });
    await mount();
    await press('logo-upload');
    expect(un).toHaveBeenCalled();
  });
  it('xóa logo: hỏi xác nhận → DELETE → hết logo; Hủy thì không gọi', async () => {
    settingsReply = ok(mkSettings({ logo_url: '/api/logo?tenant=abc' }));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await mount();
    await press('logo-delete');
    expect(reqs('/api/settings/logo', 'DELETE')).toHaveLength(0);
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => Promise<void> }[];
    expect(buttons.map((b) => b.text)).toEqual(['Hủy', 'Xóa']);
    await act(async () => { await buttons[1].onPress!(); });
    await flush();
    expect(reqs('/api/settings/logo', 'DELETE')).toHaveLength(1);
    expect(has('logo-empty')).toBe(true);
    expect(text()).toContain('Đã xóa logo');
  });
  it('xóa logo lỗi 500 → báo lỗi, logo còn', async () => {
    settingsReply = ok(mkSettings({ logo_url: '/api/logo?tenant=abc' }));
    logoDeleteReply = { status: 500, body: { error: 'Lỗi máy chủ.' } };
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await mount();
    await press('logo-delete');
    await act(async () => { await (alert.mock.calls[0][2] as any)[1].onPress(); });
    await flush();
    expect(text()).toContain('Lỗi máy chủ.');
    expect(has('logo-image')).toBe(true);
  });
  it('prepareLogo/mimeFromBase64 (thuần): 4 định dạng + WebP cần RIFF…WEBP', () => {
    expect(mimeFromBase64(b64(PNG))).toBe('image/png');
    expect(mimeFromBase64(b64(JPG))).toBe('image/jpeg');
    expect(mimeFromBase64(b64(GIF))).toBe('image/gif');
    expect(mimeFromBase64(b64(WEBP))).toBe('image/webp');
    expect(mimeFromBase64(b64([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45]))).toBeNull(); // WAV
    expect(byteLengthOfBase64(b64([1, 2, 3, 4]))).toBe(4);
    expect(prepareLogo(null)).toEqual({ ok: false, error: expect.stringContaining('PNG, JPG, GIF hoặc WebP') });
    expect(prepareLogo({ base64: b64(JPG, 10), fileSize: 2 * 1024 * 1024 })).toMatchObject({ ok: true });
    expect(prepareLogo({ base64: b64(JPG, 10), fileSize: 2 * 1024 * 1024 + 1 })).toEqual({ ok: false, error: 'Ảnh quá lớn (tối đa 2 MB).' });
  });
});

describe('§4 quyền thông báo', () => {
  it('đã cấp → "Đã bật", không có nút bật', async () => {
    await mount();
    expect(text()).toContain('Đã bật');
    expect(has('push-enable')).toBe(false);
  });
  it('chưa cấp (còn hỏi được) → "Chưa bật" + nút; bấm → hỏi quyền, cấp xong → đăng ký token + cập nhật trạng thái', async () => {
    getPerm.mockResolvedValue({ granted: false, canAskAgain: true });
    reqPerm.mockImplementation(async () => { getPerm.mockResolvedValue({ granted: true, canAskAgain: true }); return { granted: true, canAskAgain: true }; });
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    await mount();
    expect(host('push-status').props.children).toBe('Chưa bật');
    await press('push-enable');
    expect(reqPerm).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(KEY_ASKED)).toBe('1');
    expect(reqs('/api/push/register', 'POST')).toHaveLength(1);
    expect(reqs('/api/push/register')[0].body.expo_push_token).toMatch(/^ExponentPushToken\[/);
    expect(host('push-status').props.children).toBe('Đã bật');
    expect(text()).toContain('Đã bật thông báo.');
    expect(has('push-enable')).toBe(false);
  });
  it('bị từ chối (canAskAgain=false) → "Đã bị từ chối"; bấm → mở Cài đặt iPhone, KHÔNG hỏi lại', async () => {
    getPerm.mockResolvedValue({ granted: false, canAskAgain: false });
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never);
    await mount();
    expect(host('push-status').props.children).toBe('Đã bị từ chối');
    await press('push-enable');
    expect(open).toHaveBeenCalledTimes(1);
    expect(reqPerm).not.toHaveBeenCalled();
    expect(reqs('/api/push/register')).toHaveLength(0);
    expect(text()).toContain('Cài đặt iPhone');
  });
  it('M8 đã hỏi + từ chối nhưng hệ thống còn cho hỏi (canAskAgain=true) → vẫn hỏi lại được từ Cài đặt', async () => {
    await AsyncStorage.setItem(KEY_ASKED, '1');
    getPerm.mockResolvedValue({ granted: false, canAskAgain: true });
    reqPerm.mockResolvedValue({ granted: false, canAskAgain: false });
    await mount();
    await press('push-enable');
    expect(reqPerm).toHaveBeenCalledTimes(1);
    expect(text()).toContain('Quyền thông báo chưa được cấp.');
    expect(reqs('/api/push/register')).toHaveLength(0);
  });
  it('quay lại từ Cài đặt iPhone (app active) sau khi bật quyền → trạng thái tự cập nhật', async () => {
    getPerm.mockResolvedValue({ granted: false, canAskAgain: false });
    let handler: ((s: string) => void) | null = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_t: string, h: (s: string) => void) => { handler = h; return { remove: jest.fn() }; }) as never);
    await mount();
    expect(host('push-status').props.children).toBe('Đã bị từ chối');
    getPerm.mockResolvedValue({ granted: true, canAskAgain: true });
    await act(async () => { handler!('active'); });
    await flush();
    expect(host('push-status').props.children).toBe('Đã bật');
  });
  it('getPermissionsAsync ném lỗi → "Không đọc được trạng thái", màn vẫn dùng được; bấm bật không crash', async () => {
    getPerm.mockRejectedValue(new Error('boom'));
    await mount();
    expect(text()).toContain('Không đọc được trạng thái');
    expect(has('save-settings')).toBe(true);
    await press('push-enable');
    expect(text()).toContain('Không bật được thông báo.');
  });
  it('requestPermissionsAsync ném lỗi → thông báo, không crash', async () => {
    getPerm.mockResolvedValue({ granted: false, canAskAgain: true });
    reqPerm.mockRejectedValue(new Error('boom'));
    await mount();
    await press('push-enable');
    expect(text()).toContain('Không bật được thông báo.');
  });
  it('cấp quyền nhưng server đăng ký 500 → báo chưa đăng ký được thiết bị, không crash', async () => {
    getPerm.mockResolvedValue({ granted: false, canAskAgain: true });
    reqPerm.mockImplementation(async () => { getPerm.mockResolvedValue({ granted: true, canAskAgain: true }); return { granted: true }; });
    fetchMock.mockImplementation(async (url: string, init: any) => {
      const path = String(url).replace(API_BASE_URL, '');
      log.push({ path, method: init?.method ?? 'GET', body: undefined });
      const r = path === '/api/push/register' ? { status: 500, body: {} } : server({ path, method: init?.method ?? 'GET', body: undefined });
      return { ok: r.status < 400, status: r.status, text: async () => JSON.stringify(r.body) };
    });
    await mount();
    await press('push-enable');
    expect(text()).toContain('chưa đăng ký được thiết bị');
  });
});

describe('§5 đăng xuất + §7 an toàn/layout', () => {
  it('Đăng xuất gọi signOut (luồng M2 giữ nguyên)', async () => {
    await mount();
    await press('logout');
    expect(signOut).toHaveBeenCalledTimes(1);
  });
  it('không gọi tenant liam / domain lạ; mọi request qua API_BASE_URL kèm Bearer; không log token', async () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    await mount();
    await press('save-settings');
    for (const c of fetchMock.mock.calls) {
      expect(String(c[0]).startsWith(API_BASE_URL)).toBe(true);
      expect(c[1].headers.Authorization).toBe('Bearer tok-test');
    }
    expect(JSON.stringify(log)).not.toMatch(/"tenant":|"slug":|"modules":|"timezone":/);
    expect(spy).not.toHaveBeenCalled();
  });
  it('màn hẹp 390px: không phần tử nào đặt width cố định > 390; thẻ trắng + nút đồng/navy theo §2.7', async () => {
    await mount();
    const widths = tree.root.findAll(() => true).map((n: any) => StyleSheet.flatten(n.props?.style)?.width).filter((w: unknown) => typeof w === 'number');
    expect(Math.max(0, ...widths)).toBeLessThanOrEqual(390 - 48);
    const save = StyleSheet.flatten(tree.root.findAll((n: any) => n.props?.testID === 'save-settings' && typeof n.props.style === 'function')[0]?.props.style({ pressed: false }) ?? []);
    expect(JSON.stringify(save)).toContain('#9a7b2d');
  });
});

// QC M9 (độc lập, không phải maker/Supervisor) — 11 test bổ sung: kiểm chứng lại 3 lỗi
// maker nói đã sửa (a)(b)(c) + các đường lỗi chính maker/Supervisor chưa bao phủ trong repo.
describe('QC M9 — 3 lỗi maker nói đã sửa + đường lỗi chưa bao phủ', () => {
  const qcAsset = (base64: string, fileSize?: number) => ({ canceled: false, assets: [{ uri: 'file:///x.png', base64, fileSize }] });
  it('(a) màn đang tải vẫn có nút Đăng xuất và bấm được', async () => {
    fetchMock.mockImplementation(async (url: string, init: any) => {
      const path = String(url).replace(API_BASE_URL, '');
      if (path === '/api/settings') return new Promise(() => {});
      const rec: Rec = { path, method: init?.method ?? 'GET', body: undefined };
      log.push(rec);
      const r = server(rec);
      return { ok: r.status < 400, status: r.status, text: async () => JSON.stringify(r.body) };
    });
    await mount();
    expect(has('settings-loading')).toBe(true);
    expect(has('logout')).toBe(true);
    await press('logout');
    expect(signOut).toHaveBeenCalledTimes(1);
  });
  it('(b) GET 200 nhưng thiếu settings → màn lỗi, không crash, Thử lại khôi phục', async () => {
    settingsReply = { status: 200, body: { tenant: 'abc' } };
    await mount();
    expect(has('settings-load-error')).toBe(true);
    expect(text()).toContain('Dữ liệu cài đặt không hợp lệ');
    settingsReply = ok();
    await press('settings-retry');
    expect(has('save-settings')).toBe(true);
  });
  it('(c) màn lỗi tải vẫn có nút Gói & thanh toán → sang màn Billing', async () => {
    settingsReply = { status: 500, body: { error: 'Lỗi máy chủ.' } };
    await mount();
    expect(has('settings-load-error')).toBe(true);
    expect(has('open-billing')).toBe(true);
    await press('open-billing');
    expect(mockNavigate).toHaveBeenCalledWith('Billing');
  });
  it('GET 200 thiếu types → dùng loại mặc định, lọc theo module BĐS tắt', async () => {
    settingsReply = { status: 200, body: { tenant: 'abc', settings: mkSettings({ modules: { bao_hiem: true, bat_dong_san: false } }) } };
    await mount();
    expect(has('type-tu_van_bao_hiem')).toBe(true);
    expect(has('type-xem_nha')).toBe(false);
    expect(has('save-settings')).toBe(true);
  });
  it("PUT 400 với thông điệp server lạ (không nằm trong validate client) → hiện đúng thông điệp, giữ dữ liệu", async () => {
    putReply = () => ({ status: 400, body: { error: "Không được sửa trường 'slug'." } });
    await mount();
    await typeInto('f-display-name', 'Đang gõ dở');
    await press('save-settings');
    expect(text()).toContain("Không được sửa trường 'slug'.");
    expect(text()).not.toContain('Đã lưu');
    expect(valueOf('f-display-name')).toBe('Đang gõ dở');
  });
  it('PUT 200 nhưng thiếu settings → không crash, màn lỗi hiện, Thử lại khôi phục', async () => {
    putReply = () => ({ status: 200, body: { tenant: 'abc' } });
    await mount();
    await typeInto('f-display-name', 'Tên mới');
    await press('save-settings');
    expect(tree).not.toBeNull();
    expect(has('settings-load-error')).toBe(true);
    settingsReply = ok(mkSettings({ display_name: 'ABC Bảo hiểm' }));
    await press('settings-retry');
    expect(has('save-settings')).toBe(true);
  });
  it('bấm đổi logo 2 lần liên tiếp → 1 POST', async () => {
    picker.mockResolvedValue(qcAsset(PNG_B64, 100));
    await mount();
    await act(async () => { const p = findPress('logo-upload').props.onPress(); findPress('logo-upload').props.onPress(); await p; });
    await flush();
    expect(reqs('/api/settings/logo', 'POST')).toHaveLength(1);
  });
  it('bấm Xóa logo 2 lần liên tiếp (sau xác nhận) → 1 DELETE', async () => {
    settingsReply = ok(mkSettings({ logo_url: '/api/logo?tenant=abc' }));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await mount();
    await press('logo-delete');
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => Promise<void> }[];
    await act(async () => { const p = buttons[1].onPress!(); buttons[1].onPress!(); await p; });
    await flush();
    expect(reqs('/api/settings/logo', 'DELETE')).toHaveLength(1);
    expect(text()).toContain('Đã xóa logo');
  });
  it('đổi tài khoản (unmount + mount lại tenant khác) → tải đúng cài đặt tenant mới', async () => {
    await mount();
    expect(text()).toContain('ABC Bảo hiểm');
    expect(reqs('/api/settings', 'GET')).toHaveLength(1);
    act(() => tree.unmount()); tree = null;
    settingsReply = ok(mkSettings({ display_name: 'XYZ Realtor', business_name: 'XYZ Realty', contact_email: 'hi@xyz.vn' }));
    await mount();
    expect(text()).toContain('XYZ Realtor');
    expect(text()).not.toContain('ABC Bảo hiểm');
    expect(reqs('/api/settings', 'GET')).toHaveLength(2);
  });
  it('notify_email quá 120 ký tự → lỗi client, không gọi mạng', async () => {
    await mount();
    await typeInto('f-notify-email', `${'a'.repeat(116)}@x.vn`); // 121 ký tự
    await press('save-settings');
    expect(text()).toContain('Địa chỉ email quá dài (tối đa 120 ký tự).');
    expect(reqs('/api/settings', 'PUT')).toHaveLength(0);
  });
  it('logo upload: server trả 400 "Ảnh quá lớn" → hiện đúng thông điệp, logo cũ còn', async () => {
    settingsReply = ok(mkSettings({ logo_url: '/api/logo?tenant=abc' }));
    picker.mockResolvedValue(qcAsset(PNG_B64, 100));
    logoPostReply = () => ({ status: 400, body: { error: 'Ảnh quá lớn (tối đa 2 MB).' } });
    await mount();
    await press('logo-upload');
    expect(text()).toContain('Ảnh quá lớn (tối đa 2 MB).');
    expect(has('logo-image')).toBe(true);
  });
});
