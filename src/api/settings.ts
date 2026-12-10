// M9: Cài đặt tenant. Contract thật: GET/PUT /api/settings, POST/DELETE /api/settings/logo, GET /api/auth/status.
// Mọi gọi qua apiRequest (Bearer; 401 → xóa token + về đăng nhập). KHÔNG gửi slug/tenant/modules/timezone.
import { API_BASE_URL, apiRequest } from './client';

export type ApptType = { id: string; label: string };
export type TenantSettings = {
  business_name: string;
  display_name: string;
  contact_email: string;
  contact_phone: string;
  notify_email: string;
  booking_open_hour: number;
  booking_close_hour: number;
  slot_min: number;
  appointment_types_enabled: string[];
  timezone: string;
  modules: { bao_hiem?: boolean; bat_dong_san?: boolean };
  logo_url: string | null;
};
export type SettingsResponse = { tenant: string; settings: TenantSettings; types: ApptType[] };
export type AuthStatus = { logged_in?: boolean; email?: string; tenant?: string; modules?: TenantSettings['modules'] };

/** Trường được phép sửa (server cấm slug/tenant/modules...). */
export type SettingsUpdate = Pick<
  TenantSettings,
  | 'display_name'
  | 'contact_email'
  | 'contact_phone'
  | 'notify_email'
  | 'booking_open_hour'
  | 'booking_close_hour'
  | 'slot_min'
  | 'appointment_types_enabled'
>;

export const SLOT_CHOICES = [15, 30, 60, 120] as const;
export const LOGO_MAX_BYTES = 2 * 1024 * 1024; // khớp server LOGO_MAX_BYTES

export const getAuthStatus = (): Promise<AuthStatus> => apiRequest<AuthStatus>('/api/auth/status');
export const getSettings = (): Promise<SettingsResponse> => apiRequest<SettingsResponse>('/api/settings');
export const putSettings = (body: SettingsUpdate): Promise<SettingsResponse> =>
  apiRequest<SettingsResponse>('/api/settings', { method: 'PUT', body });

/** Logo gửi JSON base64 như web F25 (không multipart). `image` = "data:<mime>;base64,...". */
export const uploadLogo = (image: string): Promise<{ tenant: string; logo_url: string | null }> =>
  apiRequest('/api/settings/logo', { method: 'POST', body: { image } });
export const deleteLogo = (): Promise<{ tenant: string; logo_url: string | null }> =>
  apiRequest('/api/settings/logo', { method: 'DELETE' });

/** logo_url server trả đường dẫn tương đối (/api/logo?tenant=slug) → URL đầy đủ; v để tránh cache sau khi đổi logo. */
export function logoSource(logoUrl: string | null | undefined, version: number): string | null {
  if (!logoUrl) return null;
  const abs = /^https?:\/\//i.test(logoUrl) ? logoUrl : `${API_BASE_URL}${logoUrl.startsWith('/') ? '' : '/'}${logoUrl}`;
  return `${abs}${abs.includes('?') ? '&' : '?'}v=${version}`;
}
