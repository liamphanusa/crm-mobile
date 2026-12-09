import React from 'react';
import { textOf } from '../test-utils/text';
import { create, act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { RootNavigator, TAB_TITLES } from '../src/navigation';

it('khung điều hướng render đủ 5 tab đúng tên (đã đăng nhập)', async () => {
  await SecureStore.setItemAsync('crm_auth_token', 'tok');
  (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ status: 200, ok: true, text: async () => '{"logged_in":true}' }));
  let tree: ReturnType<typeof create>;
  await act(async () => {
    tree = create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <RootNavigator />
      </SafeAreaProvider>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  const json = textOf(tree!.toJSON());
  for (const t of TAB_TITLES) expect(json).toContain(t);
  await act(async () => {
    tree!.unmount();
    await new Promise((r) => setTimeout(r, 50));
  });
});
