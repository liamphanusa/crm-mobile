import React from 'react';
import { create, act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { textOf } from '../test-utils/text';
import { API_BASE_URL, TOKEN_KEY, onUnauthorized } from '../src/api/client';
import { RootNavigator } from '../src/navigation';
import { AuthContext } from '../src/auth/AuthContext';
import { isBillingBlocked, setBillingBlocked } from '../src/auth/billingGate';
import { BillingScreen, describeBilling } from '../src/screens/billing';
import { PRODUCT_ID, StoreFailure, StoreKitApi, StoreTransaction, setStoreKit } from '../src/billing/storekit';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'dismiss' })) }));

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const fetchMock = jest.fn();
const openBrowser = WebBrowser.openBrowserAsync as unknown as jest.Mock;

type Rec = { path: string; method: string; body: any };
type Reply = { status: number; body?: unknown };
let log: Rec[] = [];
let status: any;
let hasCustomer = false;
let verifyReply: (r: Rec) => Reply;
let portalReply: Reply;
let contactsReply: Reply;
let tokenReply: Reply;

const SECRET_JWS = 'eyJhbGciOiJFUzI1NiJ9.SECRETPAYLOAD.SECRETSIG';
const billing = (o: Record<string, unknown> = {}) => ({
  status: 'trial', blocked: false, reason: null, banner: false, trial_days_left: 5, grace_days_left: null,
  grace_ends_at: '', trial_ends_at: '2026-12-14', ...o,
});
const TX: StoreTransaction = { sku: PRODUCT_ID, transactionId: '2000001', signedTransaction: SECRET_JWS };

function server(r: Rec): Reply {
  if (r.path === '/api/billing/status') return { status: 200, body: { tenant: 't', stripe_configured: true, has_customer: hasCustomer, billing: status } };
  if (r.path === '/api/billing/apple-verify') return verifyReply(r);
  if (r.path === '/api/billing/portal') return portalReply;
  if (r.path === '/api/auth/status') return { status: 200, body: { logged_in: true } };
  if (r.path === '/api/contacts') return contactsReply;
  if (r.path === '/api/auth/token') return tokenReply;
  return { status: 404, body: { error: 'Không tìm thấy đường dẫn API.' } };
}

// StoreKit giả, điều khiển được từng bước.
type Fake = StoreKitApi & {
  emit: (t: StoreTransaction) => void;
  emitError: (e: StoreFailure) => void;
  calls: string[];
  finished: StoreTransaction[];
  products: { sku: string; displayPrice: string }[];
  purchaseImpl: () => Promise<void>;
  restoreImpl: () => Promise<StoreTransaction[]>;
  isAvailable: boolean;
};
function makeFake(): Fake {
  let h: { onTransaction: (t: StoreTransaction) => void; onError: (e: StoreFailure) => void } | null = null;
  const f: Fake = {
    calls: [], finished: [], products: [{ sku: PRODUCT_ID, displayPrice: '$9.99' }], isAvailable: true,
    purchaseImpl: async () => {},
    restoreImpl: async () => [],
    available: () => f.isAvailable,
    loadProducts: async () => { f.calls.push('loadProducts'); return f.products; },
    requestPurchase: async (sku) => { f.calls.push('requestPurchase:' + sku); await f.purchaseImpl(); },
    getAvailablePurchases: async () => { f.calls.push('restore'); return f.restoreImpl(); },
    listen: (handlers) => { h = handlers; return () => { h = null; }; },
    finish: async (t) => { f.finished.push(t); },
    emit: (t) => h?.onTransaction(t),
    emitError: (e) => h?.onError(e),
  };
  return f;
}
let fake: Fake;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let tree: any = null;
const flush = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function mountBilling() {
  await act(async () => { tree = create(<AuthContext.Provider value={{ state: 'authed', signedIn: () => {}, signOut: async () => {} }}><BillingScreen /></AuthContext.Provider>); });
  await flush();
}
const text = () => textOf(tree!.toJSON());
const byId = (id: string) => tree!.root.findAll((n: any) => n.props?.testID === id);
const has = (id: string) => byId(id).length > 0;
const findPress = (id: string) => byId(id).filter((n: any) => typeof n.props.onPress === 'function')[0];
const press = async (id: string) => { await act(async () => { await findPress(id).props.onPress(); }); await flush(); };
const disabled = (id: string) => !!findPress(id).props.disabled;
const reqs = (path: string) => log.filter((r) => r.path === path);

beforeEach(() => {
  store.clear();
  store.set(TOKEN_KEY, 'tok-test');
  log = [];
  status = billing();
  hasCustomer = false;
  verifyReply = () => ({ status: 200, body: { ok: true, result: 'activated', already_active: false, billing: billing({ status: 'active', trial_days_left: null }) } });
  portalReply = { status: 200, body: { url: 'https://billing.stripe.com/session/test_abc' } };
  contactsReply = { status: 200, body: { contacts: [] } };
  tokenReply = { status: 200, body: { token: 'tok-new', expires_at: '2027-01-01T00:00:00Z', tenant: 't' } };
  setBillingBlocked(false);
  fake = makeFake();
  setStoreKit(fake);
  openBrowser.mockClear();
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
afterEach(() => { setStoreKit(); onUnauthorized(null); if (tree) { act(() => tree.unmount()); tree = null; } });

describe('trạng thái gói', () => {
  it('trial: còn X ngày + giá', async () => {
    await mountBilling();
    expect(text()).toContain('Dùng thử — còn 5 ngày');
    expect(text()).toContain('$9.99/tháng');
    expect(has('billing-upgrade')).toBe(true);
    expect(log[0]).toMatchObject({ path: '/api/billing/status', method: 'GET' });
  });
  it('đang hoạt động', async () => {
    status = billing({ status: 'active', trial_days_left: null });
    await mountBilling();
    expect(text()).toContain('Đang hoạt động');
  });
  it('quá hạn thanh toán: số ngày ân hạn còn lại', async () => {
    status = billing({ status: 'past_due', trial_days_left: null, grace_days_left: 3, banner: true });
    await mountBilling();
    expect(text()).toContain('Quá hạn thanh toán');
    expect(text()).toContain('Còn 3 ngày ân hạn');
  });
  it('đã hủy', async () => {
    status = billing({ status: 'cancelled', blocked: true, reason: 'cancelled', trial_days_left: null });
    await mountBilling();
    expect(text()).toContain('Đã hủy');
    expect(has('billing-upgrade')).toBe(true);
  });
  it('describeBilling: hết trial, hết ân hạn, suspended, hôm nay là ngày cuối', () => {
    expect(describeBilling(billing({ blocked: true, trial_days_left: -2 }) as any).title).toBe('Dùng thử đã hết hạn');
    expect(describeBilling(billing({ status: 'past_due', blocked: true }) as any).detail).toContain('hết thời gian ân hạn');
    expect(describeBilling(billing({ status: 'suspended', blocked: true }) as any).title).toBe('Tạm khóa');
    expect(describeBilling(billing({ trial_days_left: 0 }) as any).title).toBe('Dùng thử — còn 0 ngày');
    expect(describeBilling(billing({ trial_days_left: null }) as any).title).toBe('Đang dùng thử');
  });
  it('lỗi tải → Thử lại tải được', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('net'));
    await mountBilling();
    expect(has('billing-retry')).toBe(true);
    expect(text()).toContain('Không kết nối được máy chủ');
    await press('billing-retry');
    expect(text()).toContain('Dùng thử — còn 5 ngày');
  });
});

describe('nút Nâng cấp / không có đường trả tiền ra web', () => {
  it('ẩn khi đã active; hiện khi trial/past_due/cancelled; ẩn khi suspended', async () => {
    for (const [st, show] of [['active', false], ['trial', true], ['past_due', true], ['cancelled', true], ['suspended', false]] as const) {
      status = billing({ status: st });
      await mountBilling();
      expect(has('billing-upgrade')).toBe(show);
      act(() => tree.unmount()); tree = null;
    }
  });
  it('không gọi /api/billing/checkout, không có link/URL web ở mọi trạng thái', async () => {
    const linking = jest.spyOn(require('react-native').Linking, 'openURL').mockResolvedValue(undefined as never);
    for (const st of ['trial', 'active', 'past_due', 'cancelled']) {
      status = billing({ status: st });
      hasCustomer = st === 'active';
      await mountBilling();
      expect(text()).not.toMatch(/https?:\/\/|www\.|checkout|stripe/i);
      const pressable = tree!.root.findAll((n: any) => typeof n.props?.onPress === 'function' && typeof n.type !== 'string').map((n: any) => n.props.testID).filter(Boolean);
      expect(new Set(pressable)).toEqual(new Set([...(st === 'active' ? [] : ['billing-upgrade']), 'billing-restore', 'logout', ...(hasCustomer ? ['billing-portal'] : [])]));
      act(() => tree.unmount()); tree = null;
    }
    expect(log.some((r) => /checkout/.test(r.path))).toBe(false);
    expect(linking).not.toHaveBeenCalled();
    linking.mockRestore();
  });
  it('StoreKit không dùng được (Expo Go/web) → nút mua + khôi phục khóa, có ghi chú', async () => {
    fake.isAvailable = false;
    await mountBilling();
    expect(disabled('billing-upgrade')).toBe(true);
    expect(disabled('billing-restore')).toBe(true);
    expect(has('billing-store-unavailable')).toBe(true);
  });
});

describe('mua gói Apple IAP', () => {
  it('thành công: lấy products → requestPurchase → verify JWS → đọc lại status → Đang hoạt động', async () => {
    fake.purchaseImpl = async () => { fake.emit(TX); };
    await mountBilling();
    const statusBefore = reqs('/api/billing/status').length;
    status = billing({ status: 'active', trial_days_left: null });
    await press('billing-upgrade');
    await flush(40);
    expect(fake.calls).toEqual(['loadProducts', 'requestPurchase:com.crmagent.app.membership']);
    const v = reqs('/api/billing/apple-verify');
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ method: 'POST', body: { transaction_jws: SECRET_JWS } });
    expect(reqs('/api/billing/status').length).toBe(statusBefore + 1);
    expect(fake.finished).toEqual([TX]);
    expect(text()).toContain('Đang hoạt động');
    expect(text()).toContain('Đã kích hoạt gói');
    expect(has('billing-upgrade')).toBe(false);
  });
  it('JWS không bao giờ bị log ra console', async () => {
    const spies = (['log', 'warn', 'error', 'info'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
    fake.purchaseImpl = async () => { fake.emit(TX); };
    await mountBilling();
    await press('billing-upgrade');
    await flush(40);
    for (const s of spies) { expect(JSON.stringify(s.mock.calls)).not.toContain('SECRETPAYLOAD'); s.mockRestore(); }
    expect(text()).not.toContain('SECRETPAYLOAD');
  });
  it('server từ chối JWS (400) → báo lỗi tiếng Việt, không finish, vẫn chưa active, bấm mua lại được', async () => {
    verifyReply = () => ({ status: 400, body: { error: 'Giao dịch Apple không hợp lệ hoặc đã hết hạn.' } });
    fake.purchaseImpl = async () => { fake.emit(TX); };
    await mountBilling();
    await press('billing-upgrade');
    await flush(40);
    expect(text()).toContain('Giao dịch Apple không hợp lệ hoặc đã hết hạn.');
    expect(fake.finished).toHaveLength(0);
    expect(text()).toContain('Dùng thử — còn 5 ngày');
    expect(disabled('billing-upgrade')).toBe(false);
    verifyReply = () => ({ status: 200, body: { ok: true, result: 'activated', already_active: false, billing: billing({ status: 'active', trial_days_left: null }) } });
    status = billing({ status: 'active', trial_days_left: null });
    await press('billing-upgrade');
    await flush(40);
    expect(text()).toContain('Đang hoạt động');
  });
  it('server 503 chưa cấu hình / mạng rớt khi verify → báo lỗi, không kẹt', async () => {
    verifyReply = () => ({ status: 503, body: { error: 'Chưa cấu hình thanh toán Apple. Vui lòng liên hệ quản trị viên.' } });
    fake.purchaseImpl = async () => { fake.emit(TX); };
    await mountBilling();
    await press('billing-upgrade'); await flush(40);
    expect(text()).toContain('Chưa cấu hình thanh toán Apple');
    expect(disabled('billing-upgrade')).toBe(false);
    // mạng rớt đúng lúc gửi verify (status chưa bị gọi) → lỗi mạng tiếng Việt, không kẹt
    fetchMock.mockImplementationOnce(async () => { throw new TypeError('net'); });
    await press('billing-upgrade'); await flush(40);
    expect(text()).toContain('Không kết nối được máy chủ');
    expect(fake.finished).toHaveLength(0);
    expect(disabled('billing-upgrade')).toBe(false);
  });
  it('người dùng hủy (requestPurchase reject user-cancelled) → thông báo, không verify, bấm lại được', async () => {
    fake.purchaseImpl = async () => { throw new StoreFailure('cancelled'); };
    await mountBilling();
    await press('billing-upgrade');
    expect(text()).toContain('Bạn đã hủy giao dịch');
    expect(reqs('/api/billing/apple-verify')).toHaveLength(0);
    expect(disabled('billing-upgrade')).toBe(false);
  });
  it('hủy báo qua listener lỗi → thông báo, không crash', async () => {
    fake.purchaseImpl = async () => { fake.emitError(new StoreFailure('cancelled')); };
    await mountBilling();
    await press('billing-upgrade');
    expect(text()).toContain('Bạn đã hủy giao dịch');
    expect(disabled('billing-upgrade')).toBe(false);
  });
  it('lỗi Apple (failed / network / pending) → thông báo tiếng Việt, bấm lại được', async () => {
    await mountBilling();
    for (const [code, frag] of [['failed', 'không thành công'], ['network', 'Không kết nối được App Store'], ['pending', 'chờ phê duyệt'], ['unavailable', 'Không dùng được App Store']] as const) {
      fake.purchaseImpl = async () => { throw new StoreFailure(code); };
      await press('billing-upgrade');
      expect(text()).toContain(frag);
      expect(disabled('billing-upgrade')).toBe(false);
    }
    expect(reqs('/api/billing/apple-verify')).toHaveLength(0);
  });
  it('lỗi lạ không phải StoreFailure → "không thành công", không crash', async () => {
    fake.purchaseImpl = async () => { throw new Error('boom'); };
    await mountBilling();
    await press('billing-upgrade');
    expect(text()).toContain('không thành công');
  });
  it('sản phẩm chưa có trên App Store (products rỗng) → báo, không requestPurchase', async () => {
    fake.products = [];
    await mountBilling();
    await press('billing-upgrade');
    expect(text()).toContain('Gói chưa sẵn sàng trên App Store');
    expect(fake.calls).toEqual(['loadProducts']);
    expect(disabled('billing-upgrade')).toBe(false);
  });
  it('giao dịch đến muộn (Ask-to-Buy duyệt xong) → tự verify', async () => {
    await mountBilling();
    status = billing({ status: 'active', trial_days_left: null });
    await act(async () => { fake.emit(TX); });
    await flush(40);
    expect(reqs('/api/billing/apple-verify')).toHaveLength(1);
    expect(text()).toContain('Đang hoạt động');
  });
  it('2 giao dịch đến cùng lúc → chỉ verify 1 lần (không gửi trùng)', async () => {
    await mountBilling();
    await act(async () => { fake.emit(TX); fake.emit(TX); });
    await flush(40);
    expect(reqs('/api/billing/apple-verify')).toHaveLength(1);
  });
  it('verify OK nhưng đọc lại status lỗi → vẫn hiện Đang hoạt động theo phản hồi verify', async () => {
    fake.purchaseImpl = async () => { fake.emit(TX); };
    await mountBilling();
    fetchMock.mockImplementationOnce(async (url: string, init: any) => { log.push({ path: String(url).replace(API_BASE_URL, ''), method: init.method, body: JSON.parse(init.body) }); return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, result: 'activated', already_active: false, billing: billing({ status: 'active', trial_days_left: null }) }) }; });
    fetchMock.mockImplementationOnce(async () => { throw new TypeError('net'); });
    await press('billing-upgrade'); await flush(40);
    expect(text()).toContain('Đang hoạt động');
    expect(fake.finished).toHaveLength(1);
  });
  it('401 khi verify → xóa token + gọi onUnauthorized (về đăng nhập), không crash', async () => {
    const h = jest.fn(); onUnauthorized(h);
    verifyReply = () => ({ status: 401, body: { error: 'Vui lòng đăng nhập.' } });
    fake.purchaseImpl = async () => { fake.emit(TX); };
    await mountBilling();
    await press('billing-upgrade'); await flush(40);
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(h).toHaveBeenCalled();
    expect(fake.finished).toHaveLength(0);
  });
  it('401 khi tải trạng thái → xóa token + về đăng nhập', async () => {
    const h = jest.fn(); onUnauthorized(h);
    fetchMock.mockImplementationOnce(async () => ({ ok: false, status: 401, text: async () => '{}' }));
    await mountBilling();
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(h).toHaveBeenCalled();
  });
});

describe('khôi phục gói đã mua', () => {
  it('có giao dịch → verify → active', async () => {
    fake.restoreImpl = async () => [TX];
    await mountBilling();
    status = billing({ status: 'active', trial_days_left: null });
    await press('billing-restore'); await flush(40);
    expect(fake.calls).toContain('restore');
    expect(reqs('/api/billing/apple-verify')[0].body).toEqual({ transaction_jws: SECRET_JWS });
    expect(text()).toContain('Đang hoạt động');
    expect(text()).toContain('Đã khôi phục gói');
    expect(fake.finished).toEqual([TX]);
  });
  it('không có giao dịch → báo không tìm thấy, không gọi server verify', async () => {
    await mountBilling();
    await press('billing-restore');
    expect(text()).toContain('Không tìm thấy gói đã mua để khôi phục.');
    expect(reqs('/api/billing/apple-verify')).toHaveLength(0);
    expect(disabled('billing-restore')).toBe(false);
  });
  it('server từ chối → báo lỗi, không finish, bấm lại được', async () => {
    fake.restoreImpl = async () => [TX];
    verifyReply = () => ({ status: 400, body: { error: 'Gói Apple này đã được dùng cho một tài khoản khác.' } });
    await mountBilling();
    await press('billing-restore');
    expect(text()).toContain('đã được dùng cho một tài khoản khác');
    expect(fake.finished).toHaveLength(0);
    expect(disabled('billing-restore')).toBe(false);
  });
  it('Apple lỗi khi lấy giao dịch → báo, không crash', async () => {
    fake.restoreImpl = async () => { throw new StoreFailure('network'); };
    await mountBilling();
    await press('billing-restore');
    expect(text()).toContain('Không kết nối được App Store');
    expect(disabled('billing-restore')).toBe(false);
  });
});

describe('Customer Portal (quản lý/hủy)', () => {
  it('chưa có hồ sơ Stripe → không có nút Portal (gói Apple: hướng dẫn Cài đặt iPhone)', async () => {
    status = billing({ status: 'active', trial_days_left: null });
    await mountBilling();
    expect(has('billing-portal')).toBe(false);
    expect(has('billing-apple-manage')).toBe(true);
  });
  it('có hồ sơ → POST portal bằng Bearer + mở URL trong trình duyệt trong app', async () => {
    hasCustomer = true; status = billing({ status: 'active', trial_days_left: null });
    await mountBilling();
    await press('billing-portal');
    expect(reqs('/api/billing/portal')).toHaveLength(1);
    expect(reqs('/api/billing/portal')[0].method).toBe('POST');
    expect(fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/api/billing/portal'))![1].headers.Authorization).toBe('Bearer tok-test');
    expect(openBrowser).toHaveBeenCalledWith('https://billing.stripe.com/session/test_abc');
  });
  it('server 400 (chưa có hồ sơ) → hiện thông báo tiếng Việt của server, không mở trình duyệt', async () => {
    hasCustomer = true;
    portalReply = { status: 400, body: { error: 'Tài khoản này chưa có hồ sơ thanh toán trên Stripe.' } };
    await mountBilling();
    await press('billing-portal');
    expect(text()).toContain('chưa có hồ sơ thanh toán');
    expect(openBrowser).not.toHaveBeenCalled();
    expect(disabled('billing-portal')).toBe(false);
  });
  it('URL không phải https → từ chối, không mở', async () => {
    hasCustomer = true;
    portalReply = { status: 200, body: { url: 'javascript:alert(1)' } };
    await mountBilling();
    await press('billing-portal');
    expect(openBrowser).not.toHaveBeenCalled();
    expect(text()).toContain('Không mở được trang quản lý thanh toán');
  });
  it('401 ở portal → xóa token + về đăng nhập', async () => {
    hasCustomer = true; const h = jest.fn(); onUnauthorized(h);
    portalReply = { status: 401, body: {} };
    await mountBilling();
    await press('billing-portal');
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(h).toHaveBeenCalled();
  });
});

describe('điều hướng', () => {
  it('Cài đặt → "Gói & thanh toán" → màn Thanh toán hiện trạng thái', async () => {
    await act(async () => {
      tree = create(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
          <RootNavigator />
        </SafeAreaProvider>,
      );
    });
    await flush();
    await act(async () => {
      const tab = tree!.root.findAll((n: any) => typeof n.props?.onPress === 'function' && /Cài đặt/.test(String(n.props.accessibilityLabel ?? '')))[0];
      tab.props.onPress();
    });
    await flush();
    expect(has('open-billing')).toBe(true);
    await press('open-billing');
    await flush(40);
    expect(has('billing-status')).toBe(true);
    expect(text()).toContain('Dùng thử — còn 5 ngày');
  });
});

const BLOCKED_BODY = { error: 'Dùng thử 7 ngày đã hết hạn. Vui lòng nâng cấp để tiếp tục sử dụng.', billing_blocked: true, billing_status: 'trial', billing_reason: 'trial_expired', tenant: 't' };
const mountApp = async () => {
  await act(async () => {
    tree = create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <RootNavigator />
      </SafeAreaProvider>,
    );
  });
  await flush(60);
};

describe('M7 fix 1: tenant hết trial/đã hủy vẫn vào được màn Thanh toán', () => {
  it('mở app có token, trạng thái gói blocked → màn đầu là Thanh toán (hết hạn + nút Nâng cấp), token còn', async () => {
    status = billing({ blocked: true, reason: 'trial_expired', trial_days_left: -3 });
    contactsReply = { status: 403, body: BLOCKED_BODY };
    await mountApp();
    expect(has('billing-status')).toBe(true);
    expect(text()).toContain('Dùng thử đã hết hạn');
    expect(has('billing-upgrade')).toBe(true);
    expect(has('login-submit')).toBe(false);
    expect(store.get(TOKEN_KEY)).toBe('tok-test');
  });
  it('API ngoài billing trả 403 billing_blocked giữa phiên → chuyển sang Thanh toán, KHÔNG đăng xuất, token còn', async () => {
    // lúc mở app gói còn hạn; sau đó server khóa → request dữ liệu đầu tiên bị 403
    contactsReply = { status: 403, body: BLOCKED_BODY };
    // lần hỏi gói đầu (lúc mở app) còn hạn; sau khi bị 403, màn Thanh toán đọc lại → đã khóa
    let n = 0;
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init: any) => {
      if (String(url).endsWith('/api/billing/status') && ++n > 1) status = billing({ blocked: true, reason: 'trial_expired', trial_days_left: -1 });
      return base(url, init);
    });
    await mountApp();
    expect(isBillingBlocked()).toBe(true);
    expect(has('billing-status')).toBe(true);
    expect(has('login-submit')).toBe(false);
    expect(store.get(TOKEN_KEY)).toBe('tok-test');
  });
  it('đăng nhập tenant hết trial (token 200) → vào Thanh toán làm màn đầu', async () => {
    store.clear();
    status = billing({ status: 'cancelled', blocked: true, reason: 'cancelled', trial_days_left: null });
    contactsReply = { status: 403, body: { ...BLOCKED_BODY, billing_status: 'cancelled', billing_reason: 'cancelled' } };
    await mountApp();
    expect(has('login-submit')).toBe(true);
    await act(async () => { byId('login-email')[0].props.onChangeText('exp@m7.test'); });
    await act(async () => { byId('login-password')[0].props.onChangeText('PassExp-1234'); });
    await press('login-submit');
    await flush(60);
    expect(store.get(TOKEN_KEY)).toBe('tok-new');
    expect(has('login-submit')).toBe(false);
    expect(has('billing-status')).toBe(true);
    expect(text()).toContain('Đã hủy');
    expect(has('billing-upgrade')).toBe(true);
  });
  it('403 KHÔNG phải billing_blocked → không chuyển màn Thanh toán', async () => {
    contactsReply = { status: 403, body: { error: 'Không có quyền.' } };
    await mountApp();
    expect(isBillingBlocked()).toBe(false);
    expect(has('billing-status')).toBe(false);
  });
  it('hồi quy: 401 giữa phiên → về đăng nhập + xóa token (không vào Thanh toán)', async () => {
    contactsReply = { status: 401, body: { error: 'x' } };
    await mountApp();
    expect(has('login-submit')).toBe(true);
    expect(has('billing-status')).toBe(false);
    expect(store.has(TOKEN_KEY)).toBe(false);
  });
  it('mua xong (status hết khóa) → cờ khóa tắt', async () => {
    status = billing({ blocked: true, reason: 'trial_expired', trial_days_left: -1 });
    await mountBilling();
    expect(isBillingBlocked()).toBe(true);
    status = billing({ status: 'active', trial_days_left: null });
    await act(async () => { fake.emit(TX); });
    await flush(60);
    expect(isBillingBlocked()).toBe(false);
  });
});

describe('M7 fix 2 (D1): người bị khóa có đường thoát — nút Đăng xuất', () => {
  const blockedApp = async (st: Record<string, unknown>) => {
    status = billing(st);
    contactsReply = { status: 403, body: BLOCKED_BODY };
    await mountApp();
  };
  it('(a) hết trial → màn Thanh toán có nút Đăng xuất (và vẫn có Nâng cấp)', async () => {
    await blockedApp({ blocked: true, reason: 'trial_expired', trial_days_left: -3 });
    expect(has('billing-status')).toBe(true);
    expect(has('billing-upgrade')).toBe(true);
    expect(has('logout')).toBe(true);
  });
  it('(b) bấm Đăng xuất → token bị xóa + về màn đăng nhập + cờ khóa tắt', async () => {
    await blockedApp({ blocked: true, reason: 'trial_expired', trial_days_left: -3 });
    await press('logout');
    await flush(60);
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(has('login-submit')).toBe(true);
    expect(has('billing-status')).toBe(false);
    expect(isBillingBlocked()).toBe(false);
  });
  it('(c) suspended → "Tạm khóa", không nút Nâng cấp, nhưng có Đăng xuất và bấm được', async () => {
    await blockedApp({ status: 'suspended', blocked: true, reason: 'suspended', trial_days_left: null });
    expect(text()).toContain('Tạm khóa');
    expect(has('billing-upgrade')).toBe(false);
    expect(has('logout')).toBe(true);
    await press('logout');
    await flush(60);
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(has('login-submit')).toBe(true);
  });
  it('(d) tenant active (không khóa) → nút Đăng xuất vẫn hiện, bấm về đăng nhập', async () => {
    status = billing({ status: 'active', trial_days_left: null });
    await mountApp();
    await act(async () => {
      const tab = tree!.root.findAll((n: any) => typeof n.props?.onPress === 'function' && /Cài đặt/.test(String(n.props.accessibilityLabel ?? '')))[0];
      tab.props.onPress();
    });
    await flush();
    await press('open-billing');
    await flush(40);
    expect(has('billing-status')).toBe(true);
    expect(byId('logout').filter((n: any) => typeof n.props.onPress === 'function').length).toBeGreaterThan(0);
    await press('logout');
    await flush(60);
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(has('login-submit')).toBe(true);
  });
  it('lỗi tải trạng thái gói khi bị khóa → vẫn có Đăng xuất (không kẹt)', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('net'));
    await mountBilling();
    expect(has('billing-retry')).toBe(true);
    expect(has('logout')).toBe(true);
  });
});
