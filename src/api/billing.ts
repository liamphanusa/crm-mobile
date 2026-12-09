// M7: trạng thái gói + xác thực giao dịch Apple + Customer Portal. Mọi gọi qua apiRequest (Bearer, 401 → đăng nhập lại).
// KHÔNG gọi /api/billing/checkout (Stripe checkout chỉ dùng trên web — Apple cấm dẫn ra web để trả tiền).
import { apiRequest } from './client';

export type BillingStatusName = 'trial' | 'active' | 'past_due' | 'cancelled' | 'suspended';
export type BillingState = {
  status: BillingStatusName | string;
  blocked: boolean;
  reason: string | null;
  banner: boolean;
  trial_days_left: number | null;
  grace_days_left: number | null;
  grace_ends_at: string;
  trial_ends_at: string;
};
export type BillingStatus = { tenant: string; stripe_configured: boolean; has_customer: boolean; billing: BillingState };

export const getBillingStatus = (): Promise<BillingStatus> => apiRequest<BillingStatus>('/api/billing/status');

/** URL Stripe Customer Portal (chỉ để quản lý/hủy gói). Cần tenant đã có hồ sơ Stripe, nếu không server trả 400 tiếng Việt. */
export async function createPortalUrl(): Promise<string> {
  const r = await apiRequest<{ url?: string }>('/api/billing/portal', { method: 'POST', body: {} });
  return typeof r?.url === 'string' ? r.url : '';
}

/** Gửi JWS giao dịch Apple lên server xác thực. KHÔNG log JWS. */
export const verifyAppleTransaction = (transactionJws: string) =>
  apiRequest<{ ok: boolean; result: string; already_active: boolean; billing: BillingState }>('/api/billing/apple-verify', {
    method: 'POST',
    body: { transaction_jws: transactionJws },
  });
