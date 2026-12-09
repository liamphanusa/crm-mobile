// Chi tiết lịch hẹn (M5, chỉ xem): GET /api/appointments/{id}. Giờ hiển thị theo giờ Los Angeles (đúng chuỗi server).
// Bỏ qua reminder_draft/reminder_note. Ghi chú trống → ẩn hàng.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, NavigationProp, useRoute, RouteProp } from '@react-navigation/native';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { errorMessage } from '../../api/auth';
import { Appointment, getAppointment } from '../../api/appointments';
import type { RootStackParamList } from '../../navigation';
import { formatDate, formatTimeRange } from '../../utils/date';
import { colors, spacing, typography } from '../../theme';

export function AppointmentDetailScreen() {
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const { id } = useRoute<RouteProp<RootStackParamList, 'AppointmentDetail'>>().params;
  const [appt, setAppt] = useState<Appointment | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (mode: 'initial' | 'refresh' = 'initial') => {
    const n = ++seq.current;
    if (mode === 'initial') setLoading(true);
    else setRefreshing(true);
    try {
      const a = await getAppointment(id);
      if (n !== seq.current) return;
      setAppt(a);
      setError(null);
    } catch (e) {
      if (n !== seq.current) return;
      setError(errorMessage(e));
    } finally {
      if (n === seq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <View style={styles.center}><ActivityIndicator testID="appt-loading" color={colors.bronze} /></View>;
  if (!appt) {
    return (
      <View style={styles.flex}>
        <EmptyState title="Không tải được lịch hẹn" hint={error ?? 'Đã có lỗi xảy ra.'} />
        <View style={styles.pad}><Button testID="appt-retry" title="Thử lại" onPress={() => void load()} /></View>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl testID="appt-refresh" refreshing={refreshing} onRefresh={() => void load('refresh')} tintColor={colors.bronze} />}
    >
      {error ? <Text testID="appt-error-banner" style={styles.error}>{error}</Text> : null}
      <Card style={styles.gap}>
        <Text testID="appt-type" style={typography.heading}>{appt.type_label}</Text>
        {appt.title ? <Text testID="appt-title" style={typography.body}>{appt.title}</Text> : null}
        <Text testID="appt-when" style={styles.when}>
          {formatDate(appt.start_at)} · {formatTimeRange(appt.start_at, appt.end_at)} (giờ Los Angeles)
        </Text>
        <Text testID="appt-status" style={typography.body}>Trạng thái: {appt.status_label}</Text>
        {appt.contact_id ? (
          <Pressable testID="appt-open-contact" accessibilityRole="button" onPress={() => nav.navigate('ContactDetail', { id: appt.contact_id as number })}>
            <Text style={styles.link}>Khách hàng: <Text testID="appt-contact-name" style={styles.linkName}>{appt.contact_name || 'Xem liên hệ'}</Text></Text>
          </Pressable>
        ) : (
          <Text testID="appt-contact-name" style={typography.body}>Khách hàng: {appt.contact_name || 'Chưa có'}</Text>
        )}
        {appt.notes ? <Text testID="appt-notes" style={typography.body}>Ghi chú: {appt.notes}</Text> : null}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, justifyContent: 'center', backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  pad: { padding: spacing.xl },
  gap: { gap: spacing.xs },
  when: { ...typography.body, color: colors.bronze, fontWeight: '600' },
  link: typography.body,
  linkName: { color: colors.bronze, fontWeight: '600', textDecorationLine: 'underline' },
  error: { color: colors.danger },
});
