// Tab "Lịch hẹn" (M5): danh sách nhóm theo ngày — "Sắp tới" trước, "Đã qua" sau. Chỉ xem.
// Kéo để làm mới; lỗi khi đã có dữ liệu → giữ dữ liệu cũ + banner.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, NavigationProp } from '@react-navigation/native';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { errorMessage } from '../../api/auth';
import { Appointment, listAppointments } from '../../api/appointments';
import type { RootStackParamList } from '../../navigation';
import { formatDate, formatTimeRange, nowString } from '../../utils/date';
import { DayGroup, groupAppointments } from '../../utils/appointments';
import { colors, spacing, typography } from '../../theme';

function Day({ group, onOpen }: { group: DayGroup; onOpen: (a: Appointment) => void }) {
  return (
    <View testID={`day-${group.date}`} style={styles.day}>
      <Text style={typography.title}>{formatDate(group.date)}</Text>
      {group.items.map((a) => (
        <Pressable key={a.id} testID={`appt-${a.id}`} accessibilityRole="button" onPress={() => onOpen(a)}>
          <Card style={styles.item}>
            <Text style={styles.time}>{formatTimeRange(a.start_at, a.end_at)}</Text>
            <Text style={typography.title}>{a.contact_name || 'Chưa có khách hàng'}</Text>
            <Text style={typography.body}>{a.type_label}</Text>
            <Text style={typography.caption}>{a.status_label}</Text>
          </Card>
        </Pressable>
      ))}
    </View>
  );
}

export function AppointmentsScreen() {
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (mode: 'initial' | 'refresh' = 'initial') => {
    const n = ++seq.current;
    if (mode === 'initial') setLoading(true);
    else setRefreshing(true);
    try {
      const list = await listAppointments();
      if (n !== seq.current) return;
      setItems(list);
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
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <View style={styles.wrap}><ActivityIndicator testID="appts-loading" color={colors.bronze} style={styles.loader} /></View>;
  if (!items) {
    return (
      <View style={styles.wrap}>
        <EmptyState title="Không tải được lịch hẹn" hint={error ?? 'Đã có lỗi xảy ra.'} />
        <View style={styles.retry}><Button testID="appts-retry" title="Thử lại" onPress={() => void load()} /></View>
      </View>
    );
  }

  const { upcoming, past } = groupAppointments(items, nowString());
  const open = (a: Appointment) => nav.navigate('AppointmentDetail', { id: a.id });

  return (
    <ScrollView
      testID="appts-scroll"
      style={styles.wrap}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl testID="appts-refresh" refreshing={refreshing} onRefresh={() => void load('refresh')} tintColor={colors.bronze} />}
    >
      {error ? <Text testID="appts-error-banner" style={styles.banner}>{error}</Text> : null}
      <Button testID="appts-open-availability" variant="secondary" title="Xem lịch trống" onPress={() => nav.navigate('Availability')} />

      {items.length === 0 ? (
        <Text testID="appts-empty" style={[typography.body, styles.muted]}>Chưa có lịch hẹn. Lịch hẹn khách đặt qua AI sẽ hiện ở đây.</Text>
      ) : null}

      {upcoming.length > 0 ? (
        <View testID="section-upcoming" style={styles.section}>
          <Text style={typography.heading}>Sắp tới</Text>
          {upcoming.map((g) => <Day key={g.date} group={g} onOpen={open} />)}
        </View>
      ) : null}
      {past.length > 0 ? (
        <View testID="section-past" style={styles.section}>
          <Text style={typography.heading}>Đã qua</Text>
          {past.map((g) => <Day key={g.date} group={g} onOpen={open} />)}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  loader: { marginTop: spacing.xxl },
  retry: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xl },
  banner: { color: colors.danger },
  muted: { color: colors.textMuted },
  section: { gap: spacing.md, marginTop: spacing.sm },
  day: { gap: spacing.sm },
  item: { gap: 2 },
  time: { ...typography.caption, color: colors.bronze, fontWeight: '600' },
});
