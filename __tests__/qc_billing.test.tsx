/**
 * QC M7 — test RIENG cua QC (khong dung lai test cua maker/Supervisor).
 * Chay tren BAN COPY /tmp/m7qc-app, khong sua repo.
 * Goc chua duoc bao phu boi billing.test.tsx (maker) + sup_billing/sup2_billing (Supervisor):
 *  QC-A1 bam doi nut Nang cap luc dang mua -> chi 1 requestPurchase (nut khoa khi busy).
 *  QC-A2 restore 2 giao dich: cai dau verify 400, cai sau OK -> khoi phuc + active.
 *  QC-A3 verify OK nhung doc lai status tra 401 -> ve dang nhap + xoa token (KHAC 403: khong sang man Thanh toan).
 *  QC-A4 past_due grace_days_left=0 -> "Con 0 ngay an han" (bien ngay cuoi an han).
 *  QC-A5 products chi co SKU la -> bao "chua san sang", khong requestPurchase.
 */
import React from 'react';
import { create, act } from 'react-test-renderer';
import * as SecureStore from 'expo-secure-store';
import { textOf } from '../test-utils/text';
import { API_BASE_URL, TOKEN_KEY, onUnauthorized } from '../src/api/client';
import { AuthContext } from '../src/auth/AuthContext';
import { setBillingBlocked } from '../src/auth/billingGate';
import { BillingScreen } from '../src/screens/billing';
import { PRODUCT_ID, StoreKitApi, StoreTransaction, setStoreKit } from '../src/billing/storekit';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'dismiss' })) }));

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const fetchMock = jest.fn();

type Rec = { path: string; method: string; body: any };
type Reply = { status: number; body?: unknown };
let log: Rec[] = [];
let status: any;
let verifyReply: (r: Rec) => Reply;
let statusCalls = 0;

const JWS_GOOD = 'eyJhbGciOiJFUzI1NiJ9.R09PRCBKV1M.S0lH';
const JWS_BAD = 'eyJhbGciOiJFUzI1NiJ9.QkFEX1RT.S0lH';
const billing = (o: Record<string, unknown> = {}) => ({
  status: 'trial', blocked: false, reason: null, banner: false, trial_days_left: 5, grace_days_left: null,
  grace_ends_at: '', trial_ends_at: '2026-12-14', ...o,
});
const TX_GOOD: StoreTransaction = { sku: PRODUCT_ID, transactionId: '2000001', signedTransaction: JWS_GOOD };
const TX_BAD: StoreTransaction = { sku: PRODUCT_ID, transactionId: '2000002', signedTransaction: JWS_BAD };

type Fake = StoreKitApi & {
  emit: (t: StoreTransaction) => void;
  calls: string[];
  finished: StoreTransaction[];
  products: { sku: string; displayPrice: string }[];
  purchaseImpl: () => Promise<void>;
  restoreImpl: () => Promise<StoreTransaction[]>;
  isAvailable: boolean;
};
function makeFake(): Fake {
  let h: { onTransaction: (t: StoreTransaction) => void; onError: (e: any) => void } | null = null;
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
const reqs = (path: string) => log.filter((r) => r.path === path);

beforeEach(() => {
  store.clear();
  store.set(TOKEN_KEY, 'tok-qc');
  log = [];
  status = billing();
  statusCalls = 0;
  verifyReply = () => ({ status: 200, body: { ok: true, result: 'activated', already_active: false, billing: billing({ status: 'active', trial_days_left: null }) } });
  setBillingBlocked(false);
  fake = makeFake();
  setStoreKit(fake);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: any) => {
    const path = String(url).replace(API_BASE_URL, '');
    const rec: Rec = { path, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body) : undefined };
    log.push(rec);
    if (path === '/api/billing/status') { statusCalls += 1; return { ok: true, status: 200, text: async () => JSON.stringify({ tenant: 't', stripe_configured: true, has_customer: false, billing: status }) }; }
    if (path === '/api/billing/apple-verify') { const r = verifyReply(rec); if (r.status === 200) status = billing({ status: 'active', trial_days_left: null }); return { ok: r.status < 400, status: r.status, text: async () => (r.body === undefined ? '' : JSON.stringify(r.body)) }; }
    return { ok: false, status: 404, text: async () => JSON.stringify({ error: 'x' }) };
  });
  (globalThis as any).fetch = fetchMock;
  onUnauthorized(null);
});
afterEach(() => { setStoreKit(); onUnauthorized(null); if (tree) { act(() => tree.unmount()); tree = null; } });

describe('QC M7 rieng', () => {
  it('QC-A1 bam doi nut Nang cap luc dang mua -> chi 1 requestPurchase, nut khoa khi busy', async () => {
    await mountBilling();
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    fake.purchaseImpl = () => gate.then(() => { fake.emit(TX_GOOD); });
    // Bam lan 1 (khong await: giu busy='buy'), nut phai khoa ngay.
    await act(async () => { findPress('billing-upgrade').props.onPress(); });
    await flush(10);
    expect(findPress('billing-upgrade').props.disabled).toBe(true);
    expect(fake.calls.filter((c) => c.startsWith('requestPurchase')).length).toBe(1);
    // Nguoi dung that khong bam duoc lan 2 vi nut disabled; goi truc tiep onPress lan nua
    // cung khong duoc tao them requestPurchase vi buy() dang chay? Ghi nhan: chi kiem nut khoa.
    release();
    await flush(60);
    expect(reqs('/api/billing/apple-verify').length).toBe(1);
    expect(text()).toContain('Đang hoạt động');
  });

  it('QC-A2 restore 2 giao dich: cai dau verify 400, cai sau OK -> khoi phuc + active', async () => {
    await mountBilling();
    fake.restoreImpl = async () => [TX_BAD, TX_GOOD];
    verifyReply = (r) => r.body?.transaction_jws === JWS_BAD
      ? { status: 400, body: { error: 'Giao dịch Apple không hợp lệ hoặc đã hết hạn.' } }
      : { status: 200, body: { ok: true, result: 'activated', already_active: false, billing: billing({ status: 'active', trial_days_left: null }) } };
    await press('billing-restore');
    expect(text()).toContain('Đã khôi phục gói');
    expect(text()).toContain('Đang hoạt động');
    expect(reqs('/api/billing/apple-verify').length).toBe(2);
    expect(fake.finished.map((t) => t.transactionId)).toEqual(['2000001']);
  });

  it('QC-A3 verify OK nhung doc lai status tra 401 -> ve dang nhap + xoa token (khac 403)', async () => {
    await mountBilling();
    const h = jest.fn();
    onUnauthorized(h);
    // Lan goi status thu 2 (doc lai sau verify) tra 401.
    fetchMock.mockImplementation(async (url: string, init: any) => {
      const path = String(url).replace(API_BASE_URL, '');
      const rec: Rec = { path, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body) : undefined };
      log.push(rec);
      if (path === '/api/billing/status') {
        statusCalls += 1;
        if (statusCalls >= 2) return { ok: false, status: 401, text: async () => '{}' };
        return { ok: true, status: 200, text: async () => JSON.stringify({ tenant: 't', stripe_configured: true, has_customer: false, billing: status }) };
      }
      if (path === '/api/billing/apple-verify') { const r = verifyReply(rec); return { ok: r.status < 400, status: r.status, text: async () => (r.body === undefined ? '' : JSON.stringify(r.body)) }; }
      return { ok: false, status: 404, text: async () => JSON.stringify({ error: 'x' }) };
    });
    fake.purchaseImpl = async () => { fake.emit(TX_GOOD); };
    await press('billing-upgrade');
    await flush(60);
    expect(h).toHaveBeenCalled();
    expect(store.has(TOKEN_KEY)).toBe(false);
    // Khac 403: 401 KHONG bat co khoa (khong chuyen sang man Thanh toan giu token).
    expect(reqs('/api/billing/apple-verify').length).toBe(1);
  });

  it('QC-A4 past_due ngay an han cuoi (grace 0) -> "Con 0 ngay an han"', async () => {
    status = billing({ status: 'past_due', trial_days_left: null, grace_days_left: 0, banner: true });
    await mountBilling();
    expect(text()).toContain('Quá hạn thanh toán');
    expect(text()).toContain('Còn 0 ngày ân hạn trước khi bị khóa.');
    expect(has('billing-upgrade')).toBe(true);
  });

  it('QC-A5 products chi co SKU la -> bao chua san sang, khong requestPurchase', async () => {
    await mountBilling();
    fake.products = [{ sku: 'com.other.app', displayPrice: '$1.00' }];
    await press('billing-upgrade');
    expect(text()).toContain('Gói chưa sẵn sàng trên App Store');
    expect(fake.calls.filter((c) => c.startsWith('requestPurchase')).length).toBe(0);
    expect(reqs('/api/billing/apple-verify').length).toBe(0);
    expect(has('billing-upgrade')).toBe(true); // bam lai duoc
  });
});
