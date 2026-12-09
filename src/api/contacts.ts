// API liên hệ (M3). Contract lấy từ server.py: GET/POST /api/contacts, GET/PUT /api/contacts/{id},
// GET /api/contacts/{id}/timeline. Mọi gọi qua apiRequest (Bearer; 401 → AuthExpired → về đăng nhập).
import { apiRequest } from './client';

// Enum khớp đúng SEGMENTS / LEAD_STAGES của server (server là nguồn duy nhất — đổi bên đó thì sửa ở đây).
export const SEGMENTS = [
  { id: 'bao_hiem', label: 'Bảo hiểm' },
  { id: 'bat_dong_san', label: 'Bất động sản' },
  { id: 'ca_hai', label: 'Cả hai' },
] as const;
export const LEAD_STAGES = [
  { id: 'moi', label: 'Mới vào' },
  { id: 'dang_lien_he', label: 'Đang liên hệ' },
  { id: 'da_noi_chuyen', label: 'Đã nói chuyện' },
  { id: 'da_hen', label: 'Đã hẹn' },
  { id: 'da_gap', label: 'Đã gặp' },
  { id: 'dang_nuoi', label: 'Đang nuôi (chưa sẵn sàng)' },
  { id: 'tu_choi', label: 'Từ chối' },
  { id: 'da_chot', label: 'Đã chốt' },
  { id: 'khong_lam_viec', label: 'Không làm việc nữa' },
] as const;

export type SegmentId = (typeof SEGMENTS)[number]['id'];
export type LeadStageId = (typeof LEAD_STAGES)[number]['id'];

export const segmentLabel = (id: string): string => SEGMENTS.find((s) => s.id === id)?.label ?? id;
export const stageLabel = (id: string): string => LEAD_STAGES.find((s) => s.id === id)?.label ?? id;

export type Contact = {
  id: number;
  name: string;
  phone: string;
  email: string;
  segment: string;
  lead_source: string;
  lead_stage: string;
  tags: string;
  notes: string;
  custom_fields: Record<string, unknown>;
  consent_sms: number;
  created_at?: string;
  updated_at?: string;
};

export type TimelineEvent = {
  id: number;
  contact_id: number;
  kind: string;
  body: string;
  created_at: string;
  from_customer?: number;
};

export type ContactInput = {
  name: string;
  phone: string;
  email: string;
  segment: string;
  lead_source: string;
  lead_stage: string;
  tags: string;
  notes: string;
  consent_sms: boolean;
};

export const listContacts = async (q = ''): Promise<Contact[]> => {
  const query = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
  const res = await apiRequest<{ contacts?: Contact[] }>(`/api/contacts${query}`);
  return Array.isArray(res?.contacts) ? res.contacts : [];
};

export const getContact = (id: number): Promise<Contact> => apiRequest<Contact>(`/api/contacts/${id}`);

export const getTimeline = async (id: number): Promise<TimelineEvent[]> => {
  const res = await apiRequest<{ events?: TimelineEvent[] }>(`/api/contacts/${id}/timeline`);
  return Array.isArray(res?.events) ? res.events : [];
};

const toPayload = (c: ContactInput) => ({
  name: c.name.trim(),
  phone: c.phone.trim(),
  email: c.email.trim(),
  segment: c.segment,
  lead_source: c.lead_source.trim(),
  lead_stage: c.lead_stage,
  tags: c.tags.trim(),
  notes: c.notes.trim(),
  consent_sms: c.consent_sms ? 1 : 0,
});

// custom_fields cố ý KHÔNG gửi: server giữ nguyên giá trị cũ khi PUT thiếu trường (partial_from).
export const createContact = (c: ContactInput): Promise<Contact> =>
  apiRequest<Contact>('/api/contacts', { method: 'POST', body: toPayload(c) });

export const updateContact = (id: number, c: ContactInput): Promise<Contact> =>
  apiRequest<Contact>(`/api/contacts/${id}`, { method: 'PUT', body: toPayload(c) });

// Tín hiệu "danh sách liên hệ đã đổi" để danh sách/chi tiết tự tải lại sau khi lưu.
const listeners = new Set<() => void>();
export function onContactsChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export const notifyContactsChanged = (): void => listeners.forEach((fn) => fn());

// Luật validate khớp validate_contact của server (cùng regex email, cùng message).
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export type FieldErrors = Partial<Record<'name' | 'email' | 'segment' | 'lead_stage', string>>;

export function validateContactInput(c: ContactInput): FieldErrors {
  const errors: FieldErrors = {};
  if (!c.name.trim()) errors.name = 'Vui lòng nhập tên liên hệ.';
  if (c.email.trim() && !EMAIL_RE.test(c.email.trim())) errors.email = 'Địa chỉ email không hợp lệ.';
  if (!SEGMENTS.some((s) => s.id === c.segment)) {
    errors.segment = 'Mảng không hợp lệ. Chọn: bảo hiểm, bất động sản hoặc cả hai.';
  }
  if (!LEAD_STAGES.some((s) => s.id === c.lead_stage)) errors.lead_stage = 'Giai đoạn lead không hợp lệ.';
  return errors;
}

export const emptyContactInput = (): ContactInput => ({
  name: '', phone: '', email: '', segment: 'bao_hiem', lead_source: '', lead_stage: 'moi', tags: '', notes: '', consent_sms: false,
});

export const contactToInput = (c: Contact): ContactInput => ({
  name: c.name ?? '',
  phone: c.phone ?? '',
  email: c.email ?? '',
  segment: c.segment || 'bao_hiem',
  lead_source: c.lead_source ?? '',
  lead_stage: c.lead_stage || 'moi',
  tags: c.tags ?? '',
  notes: c.notes ?? '',
  consent_sms: !!Number(c.consent_sms),
});
