import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation, NavigationProp } from '@react-navigation/native';
import type { RootStackParamList } from '../navigation';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import { useAuth } from '../auth/AuthContext';
import { colors, spacing } from '../theme';

// Cài đặt đầy đủ làm ở M9; M2 chỉ thêm nút Đăng xuất.
export function SettingsScreen() {
  const { signOut } = useAuth();
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const [busy, setBusy] = useState(false);
  return (
    <View style={styles.wrap}>
      <EmptyState title="Cài đặt" hint="Giờ làm việc, loại lịch hẹn và thông tin doanh nghiệp sẽ chỉnh ở đây." />
      <Card style={styles.card}>
        <Button testID="open-billing" title="Gói & thanh toán" onPress={() => nav.navigate('Billing')} />
      </Card>
      <Card style={styles.card}>
        <Button
          testID="logout"
          variant="secondary"
          disabled={busy}
          title={busy ? 'Đang đăng xuất…' : 'Đăng xuất'}
          onPress={async () => {
            setBusy(true);
            await signOut(); // màn bị gỡ sau khi về guest
          }}
        />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.background },
  card: { margin: spacing.xl, marginTop: 0 },
});
