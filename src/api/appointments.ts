// API lịch hẹn (M5) — CHỈ ĐỌC. Contract từ server.py: GET /api/appointments, GET /api/appointments/{id},
// GET /api/appointment-types, GET /api/availability?date&type. Không có hàm tạo/sửa/hủy (ngoài phạm vi M5).
// start_at/end_at là chuỗi naive 'YYYY-MM-DDTHH:MM' giờ Los Angeles: app hiển thị đúng chuỗi, không đổi múi giờ.
import { apiRequest } from './client';

export type Appointment = {
  id: number;
  contact_id: number | null;
  contact_name: string | null;
  type: string;
  type_label: string;
  title: string;
  start_at: string;
  end_at: string;
  duration_min: number;
  status: string;
  status_label: string;
  notes: string;
  retell_call_id?: string | null;
};
export type AppointmentType = { id: string; label: string; duration_min: number };
export type Availability = {
  date: string;
  type: string;
  duration_min: number;
  hours: { open: string; close: string };
  slot_min: number;
  slots: string[];
  booked: string[];
  past: string[];
};

export const listAppointments = async (): Promise<Appointment[]> => {
  const res = await apiRequest<{ appointments?: Appointment[] }>('/api/appointments');
  return Array.isArray(res?.appointments) ? res.appointments : [];
};
export const getAppointment = (id: number): Promise<Appointment> => apiRequest<Appointment>(`/api/appointments/${id}`);
/** Loại hẹn HIỆU LỰC theo module tenant (server đã lọc) — không tự lọc thêm. */
export const getAppointmentTypes = async (): Promise<AppointmentType[]> => {
  const res = await apiRequest<{ types?: AppointmentType[] }>('/api/appointment-types');
  return Array.isArray(res?.types) ? res.types : [];
};
export const getAvailability = (date: string, type: string): Promise<Availability> =>
  apiRequest<Availability>(`/api/availability?date=${encodeURIComponent(date)}&type=${encodeURIComponent(type)}`);
