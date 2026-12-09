import * as SecureStore from 'expo-secure-store';
import { isBillingBlocked, setBillingBlocked } from '../src/auth/billingGate';
import { API_BASE_URL, ApiError, AuthExpired, TOKEN_KEY, apiRequest, onUnauthorized, setToken } from '../src/api/client';

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
const fetchMock = jest.fn();

function reply(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce({
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(body),
  });
}

beforeEach(() => {
  store.clear();
  fetchMock.mockReset();
  onUnauthorized(null);
  setBillingBlocked(false);
  (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
});

describe('api client', () => {
  it('gắn header Bearer đúng và gọi base URL Railway', async () => {
    await setToken('tok-123');
    reply(200, { ok: true });
    const data = await apiRequest('/api/contacts');
    expect(data).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API_BASE_URL}/api/contacts`);
    expect(init.headers.Authorization).toBe('Bearer tok-123');
  });

  it('không có token thì không gắn header Authorization', async () => {
    reply(200, {});
    await apiRequest('/api/contacts');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  it('401 → xóa token, ném AuthExpired, gọi onUnauthorized', async () => {
    await setToken('old');
    const cb = jest.fn();
    onUnauthorized(cb);
    reply(401, { detail: 'expired' });
    await expect(apiRequest('/api/contacts')).rejects.toBeInstanceOf(AuthExpired);
    expect(store.has(TOKEN_KEY)).toBe(false);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('auth:false không gắn token và 401 không xóa token', async () => {
    await setToken('keep');
    reply(401, { detail: 'bad password' });
    await expect(apiRequest('/api/auth/token', { method: 'POST', body: { a: 1 }, auth: false })).rejects.toBeInstanceOf(ApiError);
    const init = fetchMock.mock.calls[0][1];
    expect(init.headers.Authorization).toBeUndefined();
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.body).toBe('{"a":1}');
    expect(store.get(TOKEN_KEY)).toBe('keep');
  });

  it('lỗi khác 401 → ApiError mang status, không xóa token', async () => {
    await setToken('keep');
    reply(500, { detail: 'boom' });
    await expect(apiRequest('/x')).rejects.toMatchObject({ status: 500 });
    expect(store.get(TOKEN_KEY)).toBe('keep');
  });
});

describe('lỗi mạng', () => {
  it('fetch ném TypeError → NetworkError tiếng Việt, không xóa token', async () => {
    const { NetworkError } = require('../src/api/client');
    await setToken('keep');
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    const err: any = await apiRequest('/api/contacts').catch((e) => e);
    expect(err).toBeInstanceOf(NetworkError);
    expect(err.message).toMatch(/Không kết nối được/);
    expect(store.get(TOKEN_KEY)).toBe('keep');
  });

  it('403 billing_blocked (API ngoài billing) → ApiError, GIỮ token, bật cờ khóa, không gọi onUnauthorized', async () => {
    await setToken('keep');
    const cb = jest.fn();
    onUnauthorized(cb);
    reply(403, { error: 'Hết hạn', billing_blocked: true, billing_reason: 'trial_expired' });
    await expect(apiRequest('/api/contacts')).rejects.toMatchObject({ name: 'ApiError', status: 403 });
    expect(store.get(TOKEN_KEY)).toBe('keep');
    expect(isBillingBlocked()).toBe(true);
    expect(cb).not.toHaveBeenCalled();
  });

  it('403 thường (không billing_blocked) hoặc ở /api/billing/* → không bật cờ khóa', async () => {
    await setToken('keep');
    reply(403, { error: 'Không có quyền.' });
    await expect(apiRequest('/api/contacts')).rejects.toBeInstanceOf(ApiError);
    reply(403, { error: 'Tài khoản bị khóa', billing_blocked: true });
    await expect(apiRequest('/api/billing/apple-verify', { method: 'POST', body: {} })).rejects.toBeInstanceOf(ApiError);
    expect(isBillingBlocked()).toBe(false);
    expect(store.get(TOKEN_KEY)).toBe('keep');
  });
});
