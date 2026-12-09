// API cuộc gọi AI (M6) — CHỈ ĐỌC. Contract từ server.py: GET /api/retell/calls (server đã sắp mới nhất trước),
// GET /api/retell/calls/{id}. Không có thời lượng, không có URL ghi âm trong API.
// created_at là UTC 'YYYY-MM-DD HH:MM:SS'; appt_start_at là chuỗi naive giờ Los Angeles 'YYYY-MM-DDTHH:MM'.
import { apiRequest } from './client';

export type RetellCall = {
  id: number;
  call_id: string;
  from_number: string;
  to_number: string;
  direction: string; // 'inbound' | 'outbound'
  outcome: string; // khach_that | nghi_spam | robot_im_lang
  outcome_label: string;
  need: string; // bao_hiem | bat_dong_san | khac
  need_label: string;
  summary: string;
  transcript: string;
  contact_id: number | null;
  contact_name: string | null;
  appointment_id: number | null;
  appt_start_at: string | null;
  appt_type: string | null;
  appt_type_label: string | null;
  recording_consent: number; // 0 | 1
  created_at: string;
};

export const listCalls = async (): Promise<RetellCall[]> => {
  const res = await apiRequest<{ calls?: RetellCall[] }>('/api/retell/calls');
  return Array.isArray(res?.calls) ? res.calls : [];
};
export const getCall = (id: number): Promise<RetellCall> => apiRequest<RetellCall>(`/api/retell/calls/${id}`);
