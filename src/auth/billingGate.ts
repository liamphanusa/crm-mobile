// M7 fix round 1: cờ "gói hết hạn / bị khóa" dùng chung (client.ts bật khi API trả 403 billing_blocked,
// BillingScreen tắt khi server báo hết khóa). Tách khỏi AuthContext để BillingScreen không cần Provider.
// Token vẫn còn — cờ này KHÔNG phải đăng xuất: app chỉ đưa người dùng tới màn Thanh toán.
import { useSyncExternalStore } from 'react';

let blocked = false;
const listeners = new Set<() => void>();

export const isBillingBlocked = (): boolean => blocked;

export function setBillingBlocked(next: boolean): void {
  if (blocked === next) return;
  blocked = next;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const useBillingBlocked = (): boolean => useSyncExternalStore(subscribe, isBillingBlocked, isBillingBlocked);
