// API client: Bearer token từ SecureStore; 401 → xóa token + AuthExpired + onUnauthorized.
import * as SecureStore from 'expo-secure-store';
import { setBillingBlocked } from '../auth/billingGate';

export const API_BASE_URL = 'https://web-production-2342a3ff.up.railway.app';
export const TOKEN_KEY = 'crm_auth_token';

export class AuthExpired extends Error {
  readonly name = 'AuthExpired';
  constructor() {
    super('Phiên đăng nhập đã hết hạn');
  }
}

/** fetch ném TypeError khi mất mạng/DNS/timeout — bọc lại thành thông báo tiếng Việt. */
export class NetworkError extends Error {
  readonly name = 'NetworkError';
  constructor() {
    super('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
  }
}

export class ApiError extends Error {
  readonly name = 'ApiError';
  constructor(public status: number, message: string, public body?: unknown) {
    super(message);
  }
}

export const getToken = (): Promise<string | null> => SecureStore.getItemAsync(TOKEN_KEY);
export const setToken = (token: string): Promise<void> => SecureStore.setItemAsync(TOKEN_KEY, token);
export const clearToken = (): Promise<void> => SecureStore.deleteItemAsync(TOKEN_KEY);

let unauthorizedHandler: (() => void) | null = null;
/** Màn đăng nhập (M2) đăng ký callback để quay về login khi token hết hạn. */
export function onUnauthorized(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Đường dẫn công khai (vd. đăng nhập): không gắn token, 401 không xóa token. */
  auth?: boolean;
};

const isBillingBlockedBody = (d: unknown): boolean =>
  typeof d === 'object' && d !== null && (d as { billing_blocked?: unknown }).billing_blocked === true;

export async function apiRequest<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true } = opts;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = await getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new NetworkError();
  }
  if (res.status === 401 && auth) {
    await clearToken();
    unauthorizedHandler?.();
    throw new AuthExpired();
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  // M7: 403 billing_blocked ở API ngoài /api/billing/* = gói hết hạn/hủy. KHÔNG phải lỗi đăng nhập:
  // giữ token, chỉ bật cờ để app chuyển tới màn Thanh toán (nút Nâng cấp).
  if (res.status === 403 && auth && !path.startsWith('/api/billing/') && isBillingBlockedBody(data)) {
    setBillingBlocked(true);
  }
  if (!res.ok) throw new ApiError(res.status, `HTTP ${res.status}`, data);
  return data as T;
}
