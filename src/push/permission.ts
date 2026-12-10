// M9: trạng thái quyền notification + đường bật lại (N1/N6 còn nợ của M8). Không log token.
//  granted      → đã cấp
//  undetermined → chưa cấp, hệ thống còn cho hỏi (canAskAgain !== false) → hỏi lại được
//  denied       → bị từ chối, hệ thống không cho hỏi (canAskAgain === false) → phải mở Cài đặt iPhone
//  unknown      → không đọc được trạng thái
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import { KEY_ASKED, PushStatus, ensurePushRegistered } from './push';

export type PushPermission = 'granted' | 'undetermined' | 'denied' | 'unknown';
export type EnableResult =
  | { kind: 'enabled'; push: PushStatus }
  | { kind: 'denied' } // hỏi xong vẫn không được cấp / hệ thống không cho hỏi
  | { kind: 'opened_settings' }
  | { kind: 'error' };

export async function readPushPermission(): Promise<PushPermission> {
  try {
    const p = await Notifications.getPermissionsAsync();
    if (p.granted) return 'granted';
    return p.canAskAgain === false ? 'denied' : 'undetermined';
  } catch {
    return 'unknown';
  }
}

/** Người dùng chủ động bấm "Bật thông báo". Còn hỏi được → hỏi; không thì mở Cài đặt hệ thống. Không ném. */
export async function enablePush(): Promise<EnableResult> {
  try {
    const state = await readPushPermission();
    if (state === 'unknown') return { kind: 'error' };
    if (state === 'undetermined') {
      try {
        await AsyncStorage.setItem(KEY_ASKED, '1'); // đồng bộ cờ M8: đã hỏi
      } catch {
        // bỏ qua
      }
      const r = await Notifications.requestPermissionsAsync();
      if (!r.granted) return { kind: 'denied' };
    } else if (state === 'denied') {
      await Linking.openSettings();
      return { kind: 'opened_settings' };
    }
    return { kind: 'enabled', push: await ensurePushRegistered() };
  } catch {
    return { kind: 'error' };
  }
}
