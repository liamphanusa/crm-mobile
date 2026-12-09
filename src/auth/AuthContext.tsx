import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AuthExpired, clearToken, getToken, onUnauthorized } from '../api/client';
import { checkSession, logout } from '../api/auth';
import { getBillingStatus } from '../api/billing';
import { setBillingBlocked } from './billingGate';
import { ensurePushRegistered, subscribeTokenRefresh, unregisterPush } from '../push/push';

export type AuthState = 'checking' | 'authed' | 'guest';
type Ctx = { state: AuthState; signedIn: () => void; signOut: () => Promise<void> };

const AuthCtx = createContext<Ctx | null>(null);
export const AuthContext = AuthCtx; // xuất để test dựng provider giả

export function useAuth(): Ctx {
  const v = useContext(AuthCtx);
  if (!v) throw new Error('useAuth phải nằm trong AuthProvider');
  return v;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>('checking');

  // Token hết hạn ở bất kỳ request nào → về đăng nhập.
  useEffect(() => {
    onUnauthorized(() => setState('guest'));
    return () => onUnauthorized(null);
  }, []);

  // Khởi động: không token → login, không gọi mạng; có token → xác thực bằng /api/auth/status.
  useEffect(() => {
    let alive = true;
    (async () => {
      let next: AuthState;
      try {
        const token = await getToken();
        if (!token) {
          next = 'guest';
        } else {
          try {
            if (await checkSession()) next = 'authed';
            else {
              await clearToken();
              next = 'guest';
            }
          } catch (e) {
            // AuthExpired: token đã bị client xóa → login. Lỗi mạng/5xx: chưa biết token hỏng,
            // giữ token và cho vào app (mỗi request sau tự xử lý 401).
            next = e instanceof AuthExpired ? 'guest' : 'authed';
          }
        }
      } catch {
        next = 'guest'; // không đọc được SecureStore
      }
      if (alive) setState((cur) => (cur === 'checking' ? next : cur));
    })();
    return () => {
      alive = false;
    };
  }, []);

  // M7: đăng nhập/khởi động xong → hỏi trạng thái gói (endpoint miễn gate). Hết trial/hủy → bật cờ để
  // app mở thẳng màn Thanh toán. Lỗi mạng/khác: bỏ qua (request dữ liệu đầu tiên sẽ tự bật cờ nếu 403).
  // Về đăng nhập → tắt cờ (tài khoản khác có thể đăng nhập tiếp).
  useEffect(() => {
    if (state === 'guest') {
      setBillingBlocked(false);
      return;
    }
    if (state !== 'authed') return;
    let alive = true;
    getBillingStatus()
      .then((s) => {
        if (alive && s?.billing?.blocked) setBillingBlocked(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [state]);

  // M8: chỉ khi đang đăng nhập → xin quyền (1 lần) + đăng ký token push cho TÀI KHOẢN HIỆN TẠI (Bearer của nó).
  // Đổi tài khoản = đăng xuất (unregister) rồi đăng nhập → state quay lại 'authed' → đăng ký lại cho tài khoản mới.
  // Token APNs đổi → listener đăng ký lại. Lỗi push không bao giờ ảnh hưởng đăng nhập.
  useEffect(() => {
    if (state !== 'authed') return;
    void ensurePushRegistered();
    return subscribeTokenRefresh();
  }, [state]);

  const signedIn = useCallback(() => setState('authed'), []);
  const signOut = useCallback(async () => {
    await unregisterPush(); // cần Bearer → TRƯỚC logout (revoke + xóa token); lỗi mạng vẫn xóa local
    await logout();
    setState('guest');
  }, []);

  const value = useMemo(() => ({ state, signedIn, signOut }), [state, signedIn, signOut]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
