// Gọi API xác thực (backend đã live): token, signup, revoke, status. Không chứa UI.
import { ApiError, AuthExpired, NetworkError, apiRequest, clearToken, setToken } from './client';

export type TenantChoice = { slug: string; business_name: string };
export type LoginResult = { kind: 'ok' } | { kind: 'choose'; tenants: TenantChoice[] };
export type SignupInput = {
  business_name: string;
  owner_name: string;
  email: string;
  password: string;
  slug: string;
};

export const MIN_PASSWORD = 8;
export const GENERIC_LOGIN_ERROR = 'Email hoặc mật khẩu không đúng.';
const GENERIC_ERROR = 'Có lỗi xảy ra. Vui lòng thử lại.';
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const isValidSlug = (s: string): boolean => SLUG_RE.test(s);
export const isValidEmail = (s: string): boolean => EMAIL_RE.test(s.trim());

/** Khớp slugify_business_name của server: đ→d, bỏ dấu, chữ thường, cụm ký tự lạ → "-". */
export function slugify(name: string): string {
  return name
    .trim()
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFKD')
    .replace(/[^\x00-\x7F]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function bodyOf(e: unknown): Record<string, unknown> {
  return e instanceof ApiError && e.body && typeof e.body === 'object' ? (e.body as Record<string, unknown>) : {};
}

/** Thông báo tiếng Việt an toàn cho người dùng (không lộ chi tiết nội bộ). */
export function errorMessage(e: unknown): string {
  if (e instanceof NetworkError) return e.message;
  if (e instanceof AuthExpired) return e.message;
  if (e instanceof ApiError) {
    const msg = bodyOf(e).error;
    return typeof msg === 'string' && msg ? msg : GENERIC_ERROR;
  }
  return GENERIC_ERROR;
}

export function suggestedSlugOf(e: unknown): string | null {
  const s = bodyOf(e).suggested_slug;
  return typeof s === 'string' && s ? s : null;
}

/** POST /api/auth/token (không Bearer). Thành công → lưu token vào SecureStore. */
export async function login(email: string, password: string, tenant?: string): Promise<LoginResult> {
  try {
    const res = await apiRequest<{ token: string }>('/api/auth/token', {
      method: 'POST',
      auth: false,
      body: { email: email.trim().toLowerCase(), password, ...(tenant ? { tenant } : {}) },
    });
    if (!res || typeof res.token !== 'string' || !res.token) throw new ApiError(500, 'bad token response');
    await setToken(res.token);
    return { kind: 'ok' };
  } catch (e) {
    if (e instanceof ApiError) {
      const b = bodyOf(e);
      if (e.status === 400 && b.need_tenant_choice === true && Array.isArray(b.tenants)) {
        const tenants = (b.tenants as Partial<TenantChoice>[])
          .filter((t) => t && typeof t.slug === 'string')
          .map((t) => ({ slug: t.slug as string, business_name: String(t.business_name || t.slug) }));
        if (tenants.length) return { kind: 'choose', tenants };
      }
      // Sai mật khẩu: luôn một thông báo chung, không lộ tenant/tài khoản có tồn tại hay không.
      if (e.status === 401) throw new ApiError(401, GENERIC_LOGIN_ERROR, { error: GENERIC_LOGIN_ERROR });
    }
    throw e;
  }
}

/** POST /api/auth/signup rồi đăng nhập luôn (signup không trả token). Trả về kết quả login. */
export async function signup(input: SignupInput): Promise<LoginResult> {
  const res = await apiRequest<{ tenant?: string }>('/api/auth/signup', {
    method: 'POST',
    auth: false,
    body: {
      business_name: input.business_name.trim(),
      owner_name: input.owner_name.trim(),
      email: input.email.trim().toLowerCase(),
      password: input.password,
      slug: input.slug,
    },
  });
  return login(input.email, input.password, res?.tenant || input.slug);
}

/** Thu hồi token phía server; lỗi (mạng/401/…) bị nuốt, token local luôn bị xóa. */
export async function logout(): Promise<void> {
  try {
    await apiRequest('/api/auth/token/revoke', { method: 'POST' });
  } catch {
    // vẫn đăng xuất local
  } finally {
    await clearToken();
  }
}

export type Modules = { bao_hiem: boolean; bat_dong_san: boolean };
/** Khớp migration server cho DB cũ: không có modules → cả hai bật. bao_hiem luôn bật. */
export const DEFAULT_MODULES: Modules = { bao_hiem: true, bat_dong_san: true };

export function parseModules(raw: unknown): Modules {
  const m = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (!m) return { ...DEFAULT_MODULES };
  return { bao_hiem: true, bat_dong_san: m.bat_dong_san === undefined ? true : !!m.bat_dong_san };
}

/** GET /api/auth/status → module đang bật của tenant (Pipeline dùng để ẩn/hiện board BĐS). */
export async function fetchModules(): Promise<Modules> {
  const res = await apiRequest<{ modules?: unknown }>('/api/auth/status');
  return parseModules(res?.modules);
}

/** GET /api/auth/status — true nếu phiên còn hiệu lực. AuthExpired nổi lên cho nơi gọi. */
export async function checkSession(): Promise<boolean> {
  const res = await apiRequest<{ logged_in?: boolean }>('/api/auth/status');
  return !(res && res.logged_in === false);
}
