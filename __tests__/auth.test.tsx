import React from 'react';
import { textOf } from '../test-utils/text';
import { create, act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { API_BASE_URL, TOKEN_KEY, onUnauthorized, setToken } from '../src/api/client';
import { slugify } from '../src/api/auth';
import { RootNavigator } from '../src/navigation';

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const fetchMock = jest.fn();

function reply(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce({ status, ok: status >= 200 && status < 300, text: async () => JSON.stringify(body) });
}
// Bỏ qua /api/contacts: tab Liên hệ (M3) tự tải danh sách sau khi vào app — được test riêng ở contacts.test.tsx.
// Bỏ qua /api/billing/status: sau khi vào app, AuthProvider hỏi trạng thái gói (M7 fix 1) — test riêng ở billing.test.tsx.
const calls = () =>
  fetchMock.mock.calls
    .map(([url, init]) => ({ path: String(url).replace(API_BASE_URL, ''), init }))
    .filter((c) => !c.path.startsWith('/api/contacts') && c.path !== '/api/billing/status');
const bodyOf = (i: number) => JSON.parse(calls()[i].init.body);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let tree: any = null;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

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
const find = (id: string, prop: string) => tree!.root.findAll((n: any) => n.props?.testID === id && typeof n.props[prop] === 'function')[0];
const type = async (id: string, v: string) => { await act(async () => { find(id, 'onChangeText').props.onChangeText(v); }); };
const press = async (id: string) => { await act(async () => { await find(id, 'onPress').props.onPress(); }); await flush(); };
const has = (id: string) => tree!.root.findAll((n: any) => n.props?.testID === id).length > 0;

async function fillLogin(email = 'a@b.vn', pw = 'matkhau123') {
  await type('login-email', email);
  await type('login-password', pw);
}

beforeEach(() => {
  store.clear();
  fetchMock.mockReset();
  onUnauthorized(null);
  (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
});
afterEach(async () => {
  if (tree) await act(async () => { tree!.unmount(); });
  tree = null;
});

describe('khởi động', () => {
  it('không có token → màn đăng nhập, KHÔNG gọi mạng', async () => {
    await mount();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(has('login-submit')).toBe(true);
    expect(text()).toContain('Đăng nhập');
  });

  it('có token + status 200 → vào thẳng tab, gửi Bearer', async () => {
    await setToken('tok-ok');
    reply(200, { logged_in: true, email: 'a@b.vn', tenant: 't' });
    await mount();
    expect(calls()).toHaveLength(1);
    expect(calls()[0].path).toBe('/api/auth/status');
    expect(calls()[0].init.headers.Authorization).toBe('Bearer tok-ok');
    expect(text()).toContain('Liên hệ');
    expect(has('login-submit')).toBe(false);
  });

  it('có token nhưng status 401 → về đăng nhập và xóa token', async () => {
    await setToken('tok-old');
    reply(401, { error: 'x' });
    await mount();
    expect(has('login-submit')).toBe(true);
    expect(store.has(TOKEN_KEY)).toBe(false);
  });

  it('có token nhưng status 200 logged_in:false → về đăng nhập và xóa token (QC M2: đường hết hạn chính của server)', async () => {
    await setToken('tok-expired');
    reply(200, { setup_needed: false, logged_in: false });
    await mount();
    expect(calls()).toHaveLength(1);
    expect(calls()[0].path).toBe('/api/auth/status');
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(has('login-submit')).toBe(true);
    expect(text()).toContain('Đăng nhập');
  });

  it('lúc kiểm tra hiện màn chờ', async () => {
    await setToken('tok');
    fetchMock.mockReturnValueOnce(new Promise(() => {}));
    await mount();
    expect(has('splash')).toBe(true);
    expect(text()).toContain('CRM Agent Việt');
  });

  it('lỗi mạng lúc khởi động → giữ token, vào app (không đá ra login)', async () => {
    await setToken('tok-keep');
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await mount();
    expect(store.get(TOKEN_KEY)).toBe('tok-keep');
    expect(text()).toContain('Liên hệ');
  });
});

describe('đăng nhập', () => {
  it('đúng → gọi /api/auth/token không Bearer, lưu token, vào tab', async () => {
    await mount();
    reply(200, { token: 'new-token', expires_at: '2027-01-01T00:00:00Z', tenant: 'acme' });
    await fillLogin(' A@B.vn ');
    await press('login-submit');
    expect(calls()[0].path).toBe('/api/auth/token');
    expect(calls()[0].init.method).toBe('POST');
    expect(calls()[0].init.headers.Authorization).toBeUndefined();
    expect(bodyOf(0)).toEqual({ email: 'a@b.vn', password: 'matkhau123' });
    expect(store.get(TOKEN_KEY)).toBe('new-token');
    expect(text()).toContain('Liên hệ');
  });

  it('ô mật khẩu là secureTextEntry', async () => {
    await mount();
    expect(find('login-password', 'onChangeText').props.secureTextEntry).toBe(true);
  });

  it('sai mật khẩu → lỗi chung, không lưu token, không lộ tenant, vẫn ở login', async () => {
    await mount();
    reply(401, { error: 'Email hoặc mật khẩu không đúng.' });
    await fillLogin();
    await press('login-submit');
    expect(text()).toContain('Email hoặc mật khẩu không đúng.');
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(has('login-submit')).toBe(true);
    expect(has('tenant-back')).toBe(false);
  });

  it('thiếu email/mật khẩu → báo lỗi, không gọi mạng', async () => {
    await mount();
    await press('login-submit');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(has('auth-error')).toBe(true);
  });

  it('lỗi mạng → thông báo tiếng Việt thân thiện', async () => {
    await mount();
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await fillLogin();
    await press('login-submit');
    expect(text()).toContain('Không kết nối được máy chủ');
    expect(text()).not.toContain('Network request failed');
  });

  it('tenant bị khóa (403) → hiện đúng message server', async () => {
    await mount();
    reply(403, { error: 'Gói dùng thử đã hết hạn.' });
    await fillLogin();
    await press('login-submit');
    expect(text()).toContain('Gói dùng thử đã hết hạn.');
    expect(store.has(TOKEN_KEY)).toBe(false);
  });

  it('email có 2 tenant → hiện picker, chọn rồi gọi lại kèm tenant', async () => {
    await mount();
    reply(400, {
      error: 'Email này có nhiều tài khoản.',
      need_tenant_choice: true,
      tenants: [{ slug: 'spa-a', business_name: 'Spa A' }, { slug: 'spa-b', business_name: 'Spa B' }],
    });
    await fillLogin();
    await press('login-submit');
    expect(text()).toContain('Spa A');
    expect(text()).toContain('Spa B');
    expect(store.has(TOKEN_KEY)).toBe(false);
    reply(200, { token: 'tok-b', expires_at: 'x', tenant: 'spa-b' });
    await press('tenant-spa-b');
    expect(calls()).toHaveLength(2);
    expect(bodyOf(1)).toEqual({ email: 'a@b.vn', password: 'matkhau123', tenant: 'spa-b' });
    expect(store.get(TOKEN_KEY)).toBe('tok-b');
    expect(text()).toContain('Liên hệ');
  });

  it('server trả đúng 1 tenant trong picker → vào thẳng, không hỏi', async () => {
    await mount();
    reply(400, { error: 'x', need_tenant_choice: true, tenants: [{ slug: 'solo', business_name: 'Solo' }] });
    reply(200, { token: 'tok-solo', expires_at: 'x', tenant: 'solo' });
    await fillLogin();
    await press('login-submit');
    expect(bodyOf(1).tenant).toBe('solo');
    expect(store.get(TOKEN_KEY)).toBe('tok-solo');
  });
});

describe('đăng ký', () => {
  async function fillSignup(over: Partial<Record<string, string>> = {}) {
    await press('goto-signup');
    await type('signup-business', over.business ?? 'Spa Hồng Đào');
    await type('signup-owner', over.owner ?? 'Nguyễn Văn A');
    await type('signup-email', over.email ?? 'Chu@Spa.vn');
    await type('signup-password', over.password ?? 'matkhau123');
    if (over.slug) await type('signup-slug', over.slug);
  }

  it('slugify khớp server (bỏ dấu, đ→d, ký tự lạ → gạch ngang)', () => {
    expect(slugify('Spa Hồng Đào')).toBe('spa-hong-dao');
    expect(slugify('  Đặng  & Con!! ')).toBe('dang-con');
    expect(slugify('***')).toBe('');
  });

  it('slug tự gợi ý từ tên business và sửa được', async () => {
    await mount();
    await fillSignup();
    expect(find('signup-slug', 'onChangeText').props.value).toBe('spa-hong-dao');
    await type('signup-slug', 'my-spa');
    await type('signup-business', 'Tên khác');
    expect(find('signup-slug', 'onChangeText').props.value).toBe('my-spa'); // đã sửa tay, không ghi đè
  });

  it('thành công → signup rồi token, lưu token, vào tab', async () => {
    await mount();
    reply(200, { email: 'chu@spa.vn', tenant: 'spa-hong-dao', business_name: 'Spa Hồng Đào', trial_ends_at: '2026-12-16' });
    reply(200, { token: 'signup-token', expires_at: 'x', tenant: 'spa-hong-dao' });
    await fillSignup();
    await press('signup-submit');
    expect(calls().map((c) => c.path)).toEqual(['/api/auth/signup', '/api/auth/token']);
    expect(calls()[0].init.headers.Authorization).toBeUndefined();
    expect(bodyOf(0)).toEqual({
      business_name: 'Spa Hồng Đào', owner_name: 'Nguyễn Văn A', email: 'chu@spa.vn', password: 'matkhau123', slug: 'spa-hong-dao',
    });
    expect(bodyOf(1)).toMatchObject({ email: 'chu@spa.vn', password: 'matkhau123', tenant: 'spa-hong-dao' });
    expect(store.get(TOKEN_KEY)).toBe('signup-token');
    expect(text()).toContain('Liên hệ');
  });

  it('mật khẩu < 8 ký tự → chặn client, không gọi mạng', async () => {
    await mount();
    await fillSignup({ password: '1234567' });
    await press('signup-submit');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(text()).toContain('ít nhất 8 ký tự');
  });

  it('trùng slug → báo lỗi + hiện suggested_slug, bấm dùng rồi gửi lại', async () => {
    await mount();
    reply(400, { error: "Địa chỉ 'spa-hong-dao' đã được dùng. Vui lòng chọn địa chỉ khác.", suggested_slug: 'spa-hong-dao-2' });
    await fillSignup();
    await press('signup-submit');
    expect(text()).toContain('đã được dùng');
    expect(text()).toContain('spa-hong-dao-2');
    expect(store.has(TOKEN_KEY)).toBe(false);
    await press('use-suggested-slug');
    expect(find('signup-slug', 'onChangeText').props.value).toBe('spa-hong-dao-2');
    reply(200, { email: 'chu@spa.vn', tenant: 'spa-hong-dao-2', business_name: 'x', trial_ends_at: 'y' });
    reply(200, { token: 't2', expires_at: 'x', tenant: 'spa-hong-dao-2' });
    await press('signup-submit');
    expect(bodyOf(1).slug).toBe('spa-hong-dao-2');
    expect(store.get(TOKEN_KEY)).toBe('t2');
  });

  it('signup ok nhưng lấy token lỗi → báo lỗi, không vào app', async () => {
    await mount();
    reply(200, { email: 'chu@spa.vn', tenant: 'spa-hong-dao', business_name: 'x', trial_ends_at: 'y' });
    reply(500, { error: 'Lỗi máy chủ.' });
    await fillSignup();
    await press('signup-submit');
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(text()).toContain('Lỗi máy chủ.');
  });
});

describe('đăng xuất', () => {
  async function loggedInSettings() {
    await setToken('tok-live');
    reply(200, { logged_in: true });
    await mount();
    await act(async () => {
      const tab = tree!.root.findAll(
        (n: any) => typeof n.props?.onPress === 'function' && /Cài đặt/.test(String(n.props.accessibilityLabel ?? '')),
      )[0];
      tab.props.onPress();
    });
    await flush();
    expect(has('logout')).toBe(true);
  }

  it('gọi revoke bằng Bearer + xóa token + về đăng nhập', async () => {
    await loggedInSettings();
    reply(200, { ok: true });
    await press('logout');
    // M9: màn Cài đặt tự tải /api/settings + /api/auth/status khi mở → tìm lời gọi revoke theo đường dẫn, không theo thứ tự.
    const rev = calls().find((x) => x.path === '/api/auth/token/revoke')!;
    expect(rev).toBeDefined();
    expect(rev.init.method).toBe('POST');
    expect(rev.init.headers.Authorization).toBe('Bearer tok-live');
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(has('login-submit')).toBe(true);
  });

  it('lỗi mạng khi revoke → vẫn xóa token local + về đăng nhập', async () => {
    await loggedInSettings();
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await press('logout');
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(has('login-submit')).toBe(true);
  });

  it('401 ở request bất kỳ khi đang dùng → về đăng nhập', async () => {
    await loggedInSettings();
    reply(401, {});
    const { apiRequest } = require('../src/api/client');
    await act(async () => { await apiRequest('/api/contacts').catch(() => {}); });
    expect(has('login-submit')).toBe(true);
  });
});
