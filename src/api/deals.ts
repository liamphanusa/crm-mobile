// API deal (M4). Contract từ server.py: GET /api/deals, GET/PUT /api/deals/{id},
// GET /api/insurance-stages, GET /api/realestate-stages?side=. Danh sách giai đoạn LẤY TỪ SERVER (không hardcode).
// M4 chỉ xem + đổi giai đoạn: không có hàm tạo/xóa deal.
import { apiRequest } from './client';

export type Side = 'mua' | 'ban';
export type Stage = { id: string; label: string; terminal?: boolean };

export type Deal = {
  id: number;
  contact_id: number;
  contact_name: string | null;
  title: string;
  stage: string;
  value: number;
  expected_date: string;
  notes: string;
  pipeline: string;
  side: string;
  commission: number;
  created_at?: string;
  updated_at?: string;
};

const stagesOf = (res: { stages?: Stage[] } | null): Stage[] => (res && Array.isArray(res.stages) ? res.stages : []);

export const listDeals = async (): Promise<Deal[]> => {
  const res = await apiRequest<{ deals?: Deal[] }>('/api/deals');
  return Array.isArray(res?.deals) ? res.deals : [];
};
export const getDeal = (id: number): Promise<Deal> => apiRequest<Deal>(`/api/deals/${id}`);
export const getInsuranceStages = async (): Promise<Stage[]> => stagesOf(await apiRequest('/api/insurance-stages'));
export const getRealEstateStages = async (side: Side): Promise<Stage[]> =>
  stagesOf(await apiRequest(`/api/realestate-stages?side=${side}`));

/** Danh sách giai đoạn đúng với pipeline/side của deal. */
export const stagesForDeal = (d: Pick<Deal, 'pipeline' | 'side'>): Promise<Stage[]> =>
  d.pipeline === 'bat_dong_san' ? getRealEstateStages(d.side === 'ban' ? 'ban' : 'mua') : getInsuranceStages();

export const updateDealStage = (id: number, stage: string): Promise<Deal> =>
  apiRequest<Deal>(`/api/deals/${id}`, { method: 'PUT', body: { stage } });

// Tín hiệu "deal đã đổi" để board tự tải lại sau khi đổi giai đoạn ở màn chi tiết.
const listeners = new Set<() => void>();
export function onDealsChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export const notifyDealsChanged = (): void => listeners.forEach((fn) => fn());

export const pipelineLabel = (p: string): string => (p === 'bat_dong_san' ? 'Bất động sản' : 'Bảo hiểm');
export const sideLabel = (s: string): string => (s === 'mua' ? 'Mua' : s === 'ban' ? 'Bán' : '');
