// M8 — push: đăng ký / hủy / quyền / bấm push → màn đúng. Mock expo-notifications + fetch, KHÔNG gọi mạng thật.
import React from 'react';
import { create, act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { textOf } from '../test-utils/text';
import { API_BASE_URL, TOKEN_KEY, onUnauthorized } from '../src/api/client';
import { KEY_ASKED, KEY_PUSH_TOKEN, ensurePushRegistered, isPushToken, targetFromResponse, unregisterPush } from '../src/push/push';
import { setBillingBlocked } from '../src/auth/billingGate';
import { RootNavigator } from '../src/navigation';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { eas: { projectId: 'test-project-id' } } } },
}));

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const N = Notifications as unknown as Record<string, jest.Mock>;
const fetchMock = jest.fn();
const TOKEN = 'ExponentPushToken[abcdefghijklmnop]';
const TOKEN2 = 'ExponentPushToken[zyxwvutsrqponmlk]';

type Handler = (path: string, init: { method?: string; body?: string; headers?: Record<string, string> }) => { status: number; body?: unknown } | Promise<never>;
let handler: Handler;
const res = (status: number, body: unknown = {}) => ({ status, body });
const pushCalls = () =>
  fetchMock.mock.calls
    .map(([url, init]) => ({ path: String(url).replace(API_BASE_URL, ''), init }))
    .filter((c) => c.path.startsWith('/api/push/'));
const allPaths = () => fetchMock.mock.calls.map(([url]) => String(url).replace(API_BASE_URL, ''));

function defaultHandler(path: string) {
  if (path === '/api/auth/status') return res(200, { logged_in: true });
  if (path === '/api/billing/status') return res(200, { billing: { blocked: false } });
  if (path.startsWith('/api/push/')) return res(200, { ok: true });
  if (path === '/api/auth/token/revoke') return res(200, { ok: true });
  if (path === '/api/appointments') return res(200, []);
  if (path.startsWith('/api/contacts')) return res(200, []);
  return res(200, {});
}

const APPT = { id: 42, type: 'tu_van_bao_hiem', type_label: 'Tư vấn bảo hiểm', title: 'Gặp khách', start_at: '2026-12-10 10:00:00', end_at: '2026-12-10 11:00:00', status: 'scheduled', status_label: 'Đã đặt', contact_id: null, contact_name: 'Nguyễn An', notes: '' };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let tree: any = null;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
async function mount() {
  await act(async () => {
    tree = create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <RootNavigator />
      </SafeAreaProvider>,
    );
  });
  await flush();
  await flush();
}
const text = () => textOf(tree!.toJSON());
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const find = (id: string) => tree!.root.findAll((n: any) => n.props?.testID === id && typeof n.props.onPress === 'function')[0];
const press = async (id: string) => { await act(async () => { await find(id).props.onPress(); }); await flush(); };

const response = (data: unknown, identifier = 'n1') =>
  ({ actionIdentifier: 'default', notification: { request: { identifier, content: { data } } } }) as unknown as Notifications.NotificationResponse;
let responseListener: ((r: Notifications.NotificationResponse) => void) | null;
let tokenListener: (() => void) | null;

beforeEach(async () => {
  store.clear();
  await AsyncStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: { method?: string; body?: string; headers?: Record<string, string> }) => {
    const r = await handler(String(url).replace(API_BASE_URL, ''), init);
    return { status: r.status, ok: r.status < 200 || r.status >= 300 ? false : true, text: async () => JSON.stringify(r.body ?? {}) };
  });
  handler = defaultHandler;
  (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
  onUnauthorized(null);
  setBillingBlocked(false);
  responseListener = null;
  tokenListener = null;
  N.getPermissionsAsync.mockReset().mockResolvedValue({ granted: true, canAskAgain: true });
  N.requestPermissionsAsync.mockReset().mockResolvedValue({ granted: true, canAskAgain: true });
  N.getExpoPushTokenAsync.mockReset().mockResolvedValue({ data: TOKEN });
  N.getLastNotificationResponseAsync.mockReset().mockResolvedValue(null);
  N.clearLastNotificationResponseAsync.mockReset().mockResolvedValue(undefined);
  N.addNotificationResponseReceivedListener.mockReset().mockImplementation((fn) => { responseListener = fn; return { remove: jest.fn() }; });
  N.addPushTokenListener.mockReset().mockImplementation((fn) => { tokenListener = fn; return { remove: jest.fn() }; });
  await SecureStore.setItemAsync(TOKEN_KEY, 'slug.secret');
});
afterEach(async () => {
  if (tree) await act(async () => { tree!.unmount(); });
  tree = null;
});

describe('đăng ký token', () => {
  it('vào app đã đăng nhập → xin quyền đã có → POST /api/push/register kèm Bearer + token đúng', async () => {
    await mount();
    const c = pushCalls();
    expect(c).toHaveLength(1);
    expect(c[0].path).toBe('/api/push/register');
    expect(c[0].init.method).toBe('POST');
    expect(c[0].init.headers?.Authorization).toBe('Bearer slug.secret');
    expect(JSON.parse(c[0].init.body!)).toMatchObject({ expo_push_token: TOKEN });
    expect(store.get(KEY_PUSH_TOKEN)).toBe(TOKEN);
    expect(N.requestPermissionsAsync).not.toHaveBeenCalled(); // đã cấp rồi: không hỏi
  });

  it('chưa cấp quyền → hỏi đúng 1 lần, được cấp → đăng ký', async () => {
    N.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    await mount();
    expect(N.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem(KEY_ASKED)).toBe('1');
    expect(pushCalls().map((c) => c.path)).toEqual(['/api/push/register']);
  });

  it('từ chối quyền → KHÔNG gọi register; mở app lần sau KHÔNG hỏi lại', async () => {
    N.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    N.requestPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
    await mount();
    expect(N.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(pushCalls()).toHaveLength(0);
    // "mở app lần sau": gỡ rồi dựng lại; hệ thống vẫn nói canAskAgain true (giả định xấu nhất) nhưng cờ ASKED đã ghi
    await act(async () => { tree!.unmount(); });
    tree = null;
    await mount();
    expect(N.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(pushCalls()).toHaveLength(0);
    expect(text()).toContain('Liên hệ'); // app vẫn dùng bình thường
  });

  it('server 500 → không crash, token chưa lưu; lần sau thử lại và thành công', async () => {
    let fail = true;
    handler = (p) => (p === '/api/push/register' && fail ? res(500, { error: 'boom' }) : defaultHandler(p));
    await mount();
    expect(text()).toContain('Liên hệ');
    expect(store.get(KEY_PUSH_TOKEN)).toBeUndefined();
    fail = false;
    expect(await ensurePushRegistered()).toBe('registered');
    expect(store.get(KEY_PUSH_TOKEN)).toBe(TOKEN);
  });

  it('lỗi mạng khi register → không crash', async () => {
    handler = (p) => (p === '/api/push/register' ? Promise.reject(new TypeError('net')) as Promise<never> : defaultHandler(p));
    await mount();
    expect(text()).toContain('Liên hệ');
    expect(store.get(KEY_PUSH_TOKEN)).toBeUndefined();
  });

  // QC-M8 bổ sung (đường lỗi chính chưa được bao phủ trong suite repo):
  it('QC-Q1 requestPermissionsAsync ném lỗi → error, cờ ASKED đã ghi, 0 fetch, không crash', async () => {
    N.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    N.requestPermissionsAsync.mockRejectedValue(new Error('perm boom'));
    expect(await ensurePushRegistered()).toBe('error');
    expect(await AsyncStorage.getItem(KEY_ASKED)).toBe('1');
    expect(pushCalls()).toHaveLength(0);
    expect(store.get(KEY_PUSH_TOKEN)).toBeUndefined();
  });

  it('QC-Q2 getExpoPushTokenAsync ném lỗi → error, 0 fetch, token chưa lưu', async () => {
    N.getExpoPushTokenAsync.mockRejectedValue(new Error('token boom'));
    expect(await ensurePushRegistered()).toBe('error');
    expect(pushCalls()).toHaveLength(0);
    expect(store.get(KEY_PUSH_TOKEN)).toBeUndefined();
  });

  it('QC-Q4 register 400 → error, token chưa lưu; thử lại thành công', async () => {
    let fail = true;
    handler = (p) => (p === '/api/push/register' && fail ? res(400, { error: 'Push token không hợp lệ.' }) : defaultHandler(p));
    expect(await ensurePushRegistered()).toBe('error');
    expect(store.get(KEY_PUSH_TOKEN)).toBeUndefined();
    expect(pushCalls()).toHaveLength(1);
    fail = false;
    expect(await ensurePushRegistered()).toBe('registered');
    expect(store.get(KEY_PUSH_TOKEN)).toBe(TOKEN);
    expect(pushCalls()).toHaveLength(2);
  });

  it('QC-Q6 hệ thống cấm hỏi (canAskAgain=false, chưa từng hỏi) → denied, KHÔNG gọi request, KHÔNG ghi cờ', async () => {
    N.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
    expect(await ensurePushRegistered()).toBe('denied');
    expect(N.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(KEY_ASKED)).toBeNull();
    expect(pushCalls()).toHaveLength(0);
  });

  it('401 khi register (token auth hết hạn) → về màn đăng nhập, token auth bị xóa', async () => {
    handler = (p) => (p === '/api/push/register' ? res(401, { error: 'x' }) : defaultHandler(p));
    await mount();
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(text()).toContain('Đăng nhập');
    expect(store.get(KEY_PUSH_TOKEN)).toBeUndefined();
  });

  it('token push đổi (listener) → đăng ký lại token mới', async () => {
    await mount();
    expect(pushCalls()).toHaveLength(1);
    N.getExpoPushTokenAsync.mockResolvedValue({ data: TOKEN2 });
    await act(async () => { tokenListener!(); });
    await flush();
    const c = pushCalls();
    expect(c).toHaveLength(2);
    expect(JSON.parse(c[1].init.body!).expo_push_token).toBe(TOKEN2);
  });

  it('chưa có EAS projectId → không gọi mạng (M10 mới có)', async () => {
    // projectId PLACEHOLDER bị bỏ qua — kiểm tra qua hàm: token lạ cũng không bị gửi
    N.getExpoPushTokenAsync.mockResolvedValue({ data: 'not-a-token' });
    expect(await ensurePushRegistered()).toBe('error');
    expect(pushCalls()).toHaveLength(0);
  });

  it('chưa đăng nhập (guest) → không xin quyền, không gọi push', async () => {
    store.clear();
    await mount();
    expect(text()).toContain('Đăng nhập');
    expect(N.getPermissionsAsync).not.toHaveBeenCalled();
    expect(pushCalls()).toHaveLength(0);
  });

  it('2 lần gọi cùng lúc dùng chung 1 POST', async () => {
    const [a, b] = await Promise.all([ensurePushRegistered(), ensurePushRegistered()]);
    expect([a, b]).toEqual(['registered', 'registered']);
    expect(pushCalls()).toHaveLength(1);
  });

  it('token push KHÔNG xuất hiện trong console', async () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
    handler = (p) => (p === '/api/push/register' ? res(500, {}) : defaultHandler(p));
    await mount();
    for (const s of spies) {
      expect(JSON.stringify(s.mock.calls)).not.toContain('PushToken');
      s.mockRestore();
    }
  });
});

async function openSettings() {
  await act(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tab = tree!.root.findAll((n: any) => typeof n.props?.onPress === 'function' && /Cài đặt/.test(String(n.props.accessibilityLabel ?? '')))[0];
    tab.props.onPress();
  });
  await flush();
}

describe('hủy đăng ký khi đăng xuất', () => {
  async function toSettings() {
    await mount();
    await openSettings();
  }
  it('đăng xuất → unregister (Bearer, đúng token) TRƯỚC revoke; token local xóa; về đăng nhập', async () => {
    await toSettings();
    await press('logout');
    const paths = allPaths();
    const iUn = paths.indexOf('/api/push/unregister');
    const iRev = paths.indexOf('/api/auth/token/revoke');
    expect(iUn).toBeGreaterThan(-1);
    expect(iRev).toBeGreaterThan(iUn);
    const un = pushCalls().find((c) => c.path === '/api/push/unregister')!;
    expect(un.init.headers?.Authorization).toBe('Bearer slug.secret');
    expect(JSON.parse(un.init.body!)).toEqual({ expo_push_token: TOKEN });
    expect(store.has(KEY_PUSH_TOKEN)).toBe(false);
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(text()).toContain('Đăng nhập');
  });

  it('lỗi mạng khi unregister → vẫn xóa local + vẫn đăng xuất', async () => {
    handler = (p) => (p === '/api/push/unregister' ? (Promise.reject(new TypeError('net')) as Promise<never>) : defaultHandler(p));
    await toSettings();
    await press('logout');
    expect(store.has(KEY_PUSH_TOKEN)).toBe(false);
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(text()).toContain('Đăng nhập');
  });

  it('server 500 khi unregister → vẫn đăng xuất bình thường', async () => {
    handler = (p) => (p === '/api/push/unregister' ? res(500, {}) : defaultHandler(p));
    await toSettings();
    await press('logout');
    expect(store.has(KEY_PUSH_TOKEN)).toBe(false);
    expect(text()).toContain('Đăng nhập');
  });

  it('không có token push đã đăng ký (từ chối quyền) → đăng xuất không gọi unregister', async () => {
    N.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
    await toSettings();
    await press('logout');
    expect(pushCalls()).toHaveLength(0);
    expect(text()).toContain('Đăng nhập');
  });

  it('unregisterPush độc lập: không token → không gọi mạng, không ném', async () => {
    await expect(unregisterPush()).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('cô lập tài khoản', () => {
  it('đăng xuất rồi đăng nhập tài khoản khác → register lại bằng Bearer của tài khoản MỚI', async () => {
    await mount();
    await openSettings();
    await press('logout');
    expect(text()).toContain('Đăng nhập');
    handler = (p, init) => {
      if (p === '/api/auth/token') return res(200, { token: 'other.secret2' });
      return defaultHandler(p);
    };
    // đăng nhập tài khoản khác qua UI
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const typeIn = async (id: string, v: string) => { await act(async () => { tree!.root.findAll((n: any) => n.props?.testID === id && typeof n.props.onChangeText === 'function')[0].props.onChangeText(v); }); };
    await typeIn('login-email', 'khac@b.vn');
    await typeIn('login-password', 'matkhau123');
    await press('login-submit');
    await flush();
    const regs = pushCalls().filter((c) => c.path === '/api/push/register');
    expect(regs).toHaveLength(2);
    expect(regs[0].init.headers?.Authorization).toBe('Bearer slug.secret');
    expect(regs[1].init.headers?.Authorization).toBe('Bearer other.secret2');
    expect(store.get(KEY_PUSH_TOKEN)).toBe(TOKEN);
  });
});

describe('bấm push → màn đúng', () => {
  const apptHandler: Handler = (p) => (p === '/api/appointments/42' ? res(200, APPT) : p === '/api/appointments/999' ? res(404, { error: 'Không tìm thấy' }) : defaultHandler(p));

  it('foreground/background (listener): có appointment_id → mở chi tiết lịch hẹn đó', async () => {
    handler = apptHandler;
    await mount();
    await act(async () => { responseListener!(response({ appointment_id: 42, type: 'booking' })); });
    await flush();
    expect(allPaths()).toContain('/api/appointments/42');
    expect(text()).toContain('Tư vấn bảo hiểm');
  });

  it('killed (last response lúc khởi động) → mở chi tiết đúng id', async () => {
    handler = apptHandler;
    N.getLastNotificationResponseAsync.mockResolvedValue(response({ appointment_id: 42, type: 'booking' }, 'cold-1'));
    await mount();
    await flush();
    expect(allPaths()).toContain('/api/appointments/42');
    expect(text()).toContain('Gặp khách');
  });

  it('killed + chưa đăng nhập → không mở dữ liệu; đăng nhập xong mới mở', async () => {
    handler = apptHandler;
    store.clear();
    N.getLastNotificationResponseAsync.mockResolvedValue(response({ appointment_id: 42, type: 'booking' }, 'cold-2'));
    await mount();
    expect(text()).toContain('Đăng nhập');
    expect(allPaths()).not.toContain('/api/appointments/42');
  });

  // QC-M8 bổ sung: nửa sau của luồng trên — đăng nhập xong thì tap killed MỚI mở chi tiết.
  it('QC-Q10 killed + chưa đăng nhập, đăng nhập xong → MỚI mở chi tiết lịch hẹn', async () => {
    handler = (p, init) => (p === '/api/auth/token' ? res(200, { token: 'slug.secret' }) : apptHandler(p, init));
    store.clear();
    N.getLastNotificationResponseAsync.mockResolvedValue(response({ appointment_id: 42, type: 'booking' }, 'cold-login'));
    await mount();
    expect(text()).toContain('Đăng nhập');
    expect(allPaths()).not.toContain('/api/appointments/42');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const typeIn = async (id: string, v: string) => { await act(async () => { tree!.root.findAll((n: any) => n.props?.testID === id && typeof n.props.onChangeText === 'function')[0].props.onChangeText(v); }); };
    await typeIn('login-email', 'a@b.vn');
    await typeIn('login-password', 'matkhau123');
    await press('login-submit');
    await flush();
    await flush();
    expect(allPaths()).toContain('/api/appointments/42');
    expect(text()).toContain('Gặp khách');
  });

  it.each([
    ['thiếu appointment_id', { type: 'booking' }],
    ['id không hợp lệ (chữ)', { appointment_id: 'abc', type: 'booking' }],
    ['id âm', { appointment_id: -3, type: 'booking' }],
    ['id 0', { appointment_id: 0 }],
    ['id số thực', { appointment_id: 1.5 }],
    ['data rỗng', {}],
    ['không có data', undefined],
    ['type lạ', { appointment_id: 42, type: 'other' }],
  ])('%s → mở danh sách lịch hẹn, không crash', async (_n, data) => {
    handler = apptHandler;
    await mount();
    await act(async () => { responseListener!(response(data, `x-${String(_n)}`)); });
    await flush();
    expect(allPaths().some((p) => /^\/api\/appointments\/\d+/.test(p))).toBe(false);
    expect(allPaths()).toContain('/api/appointments'); // tab Lịch hẹn tải danh sách
    expect(text()).not.toContain('Gặp khách');
  });

  it('lịch hẹn không còn (404) → về danh sách lịch hẹn, không màn lỗi, không crash', async () => {
    handler = apptHandler;
    await mount();
    await act(async () => { responseListener!(response({ appointment_id: 999, type: 'booking' }, 'gone')); });
    await flush();
    await flush();
    expect(allPaths()).toContain('/api/appointments/999');
    expect(text()).not.toContain('Không tải được lịch hẹn');
    expect(text()).not.toContain('Gặp khách');
  });

  it('cùng 1 lần bấm báo trùng (listener + last response) → chỉ mở 1 lần', async () => {
    handler = apptHandler;
    const r = response({ appointment_id: 42, type: 'booking' }, 'dup');
    N.getLastNotificationResponseAsync.mockResolvedValue(r);
    await mount();
    await act(async () => { responseListener!(r); });
    await flush();
    expect(allPaths().filter((p) => p === '/api/appointments/42')).toHaveLength(1);
  });

  it('M10/N7 đã xử lý tap (killed) → clearLastNotificationResponseAsync gọi đúng 1 lần', async () => {
    handler = apptHandler;
    N.getLastNotificationResponseAsync.mockResolvedValue(response({ appointment_id: 42, type: 'booking' }, 'clr-1'));
    await mount();
    await flush();
    expect(allPaths()).toContain('/api/appointments/42');
    expect(N.clearLastNotificationResponseAsync).toHaveBeenCalledTimes(1);
  });

  it('M10/N7 đã xử lý tap (listener) → clear; báo trùng cùng lần bấm → không clear thêm', async () => {
    handler = apptHandler;
    const r = response({ appointment_id: 42, type: 'booking' }, 'clr-2');
    await mount();
    await act(async () => { responseListener!(r); });
    await flush();
    await act(async () => { responseListener!(r); });
    await flush();
    expect(N.clearLastNotificationResponseAsync).toHaveBeenCalledTimes(1);
  });

  it('M10/N7 chưa xử lý (chưa đăng nhập) → KHÔNG clear, không đọc last response', async () => {
    handler = apptHandler;
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    N.getLastNotificationResponseAsync.mockResolvedValue(response({ appointment_id: 42, type: 'booking' }, 'clr-3'));
    await mount();
    expect(N.clearLastNotificationResponseAsync).not.toHaveBeenCalled();
    expect(N.getLastNotificationResponseAsync).not.toHaveBeenCalled();
  });

  it('M10/N7 clear ném lỗi → không crash, vẫn mở đúng lịch hẹn', async () => {
    handler = apptHandler;
    N.clearLastNotificationResponseAsync.mockRejectedValue(new Error('boom'));
    N.getLastNotificationResponseAsync.mockResolvedValue(response({ appointment_id: 42, type: 'booking' }, 'clr-4'));
    await mount();
    await flush();
    expect(text()).toContain('Gặp khách');
  });

  it('gói bị khóa (billing_blocked) → bấm push không đẩy ra khỏi màn Thanh toán', async () => {
    handler = (p) => (p === '/api/billing/status' ? res(200, { billing: { blocked: true, status: 'trial_expired' } }) : apptHandler(p, {}));
    await mount();
    await act(async () => { responseListener!(response({ appointment_id: 42, type: 'booking' }, 'blk')); });
    await flush();
    expect(allPaths()).not.toContain('/api/appointments/42');
  });
});

describe('targetFromResponse / isPushToken (thuần)', () => {
  it('id dạng chuỗi số hợp lệ được chấp nhận', () => {
    expect(targetFromResponse(response({ appointment_id: '17', type: 'booking' }))).toEqual({ kind: 'appointment', id: 17 });
  });
  it('null/undefined → danh sách', () => {
    expect(targetFromResponse(null)).toEqual({ kind: 'list' });
    expect(targetFromResponse(undefined)).toEqual({ kind: 'list' });
  });
  it('định dạng token', () => {
    expect(isPushToken(TOKEN)).toBe(true);
    expect(isPushToken('ExpoPushToken[abcdefghijklmnop]')).toBe(true);
    expect(isPushToken('abc')).toBe(false);
    expect(isPushToken(null)).toBe(false);
  });
});

describe('quy ước', () => {
  it('foreground handler hiện banner + âm', () => {
    // configureNotificationHandler chạy lúc nạp navigation
    const calls = N.setNotificationHandler.mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    return calls[0][0].handleNotification().then((r: Record<string, boolean>) => {
      expect(r).toMatchObject({ shouldShowBanner: true, shouldPlaySound: true });
    });
  });
});
