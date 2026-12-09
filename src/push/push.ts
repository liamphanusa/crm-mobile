// M8 — push notification (Expo Push). Token push là bí mật của thiết bị: KHÔNG log, KHÔNG đưa vào lỗi/thông báo.
//  - Chỉ đăng ký khi đang đăng nhập (AuthContext gọi), gửi kèm Bearer của tài khoản đó (apiRequest).
//  - Quyền: hỏi đúng 1 lần (cờ ASKED trong AsyncStorage); bị từ chối thì không hỏi lại (M9 sẽ có chỗ bật lại).
//  - Token Expo lưu SecureStore để hủy đúng token khi đăng xuất.
//  - Mọi lỗi → PushStatus, không ném ra ngoài, không crash. 401 do apiRequest xử lý (xóa token auth → về đăng nhập).
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest } from '../api/client';

export const KEY_ASKED = 'crm_push_asked';
export const KEY_PUSH_TOKEN = 'crm_push_token';

export type PushStatus = 'registered' | 'denied' | 'no_project' | 'error';

export const PUSH_TOKEN_RE = /^(?:Expo|Exponent)PushToken\[[A-Za-z0-9_-]{10,100}\]$/;
export const isPushToken = (t: unknown): t is string => typeof t === 'string' && PUSH_TOKEN_RE.test(t);

/** Foreground: hiện banner + âm mặc định (background/killed do hệ thống hiển thị). Gọi 1 lần lúc nạp app. */
export function configureNotificationHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

function projectId(): string | null {
  try {
    const c = Constants as unknown as {
      expoConfig?: { extra?: { eas?: { projectId?: unknown } } };
      easConfig?: { projectId?: unknown };
    };
    const id = c.expoConfig?.extra?.eas?.projectId ?? c.easConfig?.projectId ?? null;
    return typeof id === 'string' && id && !id.startsWith('PLACEHOLDER') ? id : null; // M10 mới có project EAS thật
  } catch {
    return null;
  }
}

let inflight: Promise<PushStatus> | null = null;
/** Đăng ký token cho tài khoản ĐANG đăng nhập. Gọi nhiều lần cùng lúc dùng chung 1 lượt (1 POST). */
export function ensurePushRegistered(): Promise<PushStatus> {
  if (inflight) return inflight;
  const p = runRegister().finally(() => {
    if (inflight === p) inflight = null;
  });
  inflight = p;
  return p;
}

async function runRegister(): Promise<PushStatus> {
  try {
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) {
      const asked = (await AsyncStorage.getItem(KEY_ASKED)) === '1';
      if (asked || perm.canAskAgain === false) return 'denied'; // đã hỏi / hệ thống không cho hỏi: không hỏi lại
      await AsyncStorage.setItem(KEY_ASKED, '1'); // ghi TRƯỚC khi hỏi: app chết giữa chừng cũng không hỏi dồn
      perm = await Notifications.requestPermissionsAsync();
      if (!perm.granted) return 'denied';
    }
    const pid = projectId();
    if (!pid) return 'no_project';
    const tk = await Notifications.getExpoPushTokenAsync({ projectId: pid });
    const token = tk?.data;
    if (!isPushToken(token)) return 'error';
    await apiRequest('/api/push/register', {
      method: 'POST',
      body: { expo_push_token: token, device_label: 'iPhone' },
    });
    await SecureStore.setItemAsync(KEY_PUSH_TOKEN, token);
    return 'registered';
  } catch {
    return 'error'; // server 5xx / mạng / 400 / 401 (đã xử lý ở client): lần đăng nhập sau thử lại
  }
}

/**
 * Hủy token của thiết bị này trên server. PHẢI gọi TRƯỚC khi thu hồi/xóa token đăng nhập (cần Bearer).
 * Lỗi mạng cũng xóa token push local (như logout M2); không bao giờ ném.
 */
export async function unregisterPush(): Promise<void> {
  try {
    const token = await SecureStore.getItemAsync(KEY_PUSH_TOKEN);
    if (!isPushToken(token)) return;
    try {
      await apiRequest('/api/push/unregister', { method: 'POST', body: { expo_push_token: token } });
    } catch {
      // vẫn xóa local
    }
  } finally {
    try {
      await SecureStore.deleteItemAsync(KEY_PUSH_TOKEN);
    } catch {
      // bỏ qua
    }
  }
}

/** Token push đổi (APNs refresh) → lấy lại token Expo và đăng ký lại. Trả hàm gỡ listener. */
export function subscribeTokenRefresh(): () => void {
  const sub = Notifications.addPushTokenListener(() => {
    void ensurePushRegistered();
  });
  return () => sub.remove();
}

// ---- Bấm push → đích điều hướng ----
export type PushTarget = { kind: 'appointment'; id: number } | { kind: 'list' };

/** payload thiếu/sai id hoặc type lạ → danh sách lịch hẹn (không bao giờ ném). */
export function targetFromResponse(resp: Notifications.NotificationResponse | null | undefined): PushTarget {
  try {
    const data = resp?.notification?.request?.content?.data as Record<string, unknown> | undefined;
    if (!data || typeof data !== 'object') return { kind: 'list' };
    if (data.type !== undefined && data.type !== 'booking') return { kind: 'list' };
    const raw = data.appointment_id;
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
    return Number.isSafeInteger(n) && n > 0 ? { kind: 'appointment', id: n } : { kind: 'list' };
  } catch {
    return { kind: 'list' };
  }
}

/** Id của lần bấm (để không xử lý lại cùng 1 response khi lắng nghe + last response trùng nhau). */
export const responseKey = (resp: Notifications.NotificationResponse | null | undefined): string | null => {
  const id = resp?.notification?.request?.identifier;
  return typeof id === 'string' && id ? `${id}:${resp?.actionIdentifier ?? ''}` : null;
};
