// Chi tiết cuộc gọi (M6, chỉ xem): GET /api/retell/calls/{id}. Không có thời lượng / ghi âm trong API → không hiện.
// Giờ created_at (UTC) đổi sang giờ Los Angeles (cố ý khác web, theo spec M6).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, NavigationProp, useRoute, RouteProp } from '@react-navigation/native';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { errorMessage } from '../../api/auth';
import { RetellCall, getCall } from '../../api/calls';
import type { RootStackParamList } from '../../navigation';
import { formatDate, formatLosAngeles, formatTime } from '../../utils/date';
import { colors, spacing, typography } from '../../theme';

function Row({ id, label, value }: { id: string; label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={typography.caption}>{label}</Text>
      <Text testID={id} style={typography.body}>{value}</Text>
    </View>
  );
}

export function CallDetailScreen() {
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const { id } = useRoute<RouteProp<RootStackParamList, 'CallDetail'>>().params;
  const [call, setCall] = useState<RetellCall | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (mode: 'initial' | 'refresh' = 'initial') => {
    const n = ++seq.current;
    if (mode === 'initial') setLoading(true);
    else setRefreshing(true);
    try {
      const c = await getCall(id);
      if (n !== seq.current) return;
      setCall(c);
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

  if (loading) return <View style={styles.center}><ActivityIndicator testID="call-loading" color={colors.bronze} /></View>;
  if (!call) {
    return (
      <View style={styles.flex}>
        <EmptyState title="Không tải được cuộc gọi" hint={error ?? 'Đã có lỗi xảy ra.'} />
        <View style={styles.pad}><Button testID="call-retry" title="Thử lại" onPress={() => void load()} /></View>
      </View>
    );
  }

  const apptWhen = call.appt_start_at ? `${formatDate(call.appt_start_at)} ${formatTime(call.appt_start_at)}` : '';
  const apptLabel = [apptWhen, call.appt_type_label].filter(Boolean).join(' · ') || 'Xem lịch hẹn';

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl testID="call-refresh" refreshing={refreshing} onRefresh={() => void load('refresh')} tintColor={colors.bronze} />}
    >
      {error ? <Text testID="call-error-banner" style={styles.error}>{error}</Text> : null}
      <Card style={styles.gap}>
        <Row id="call-contact-name" label="Khách" value={call.contact_name || '—'} />
        <Row id="call-from" label="SĐT gọi đến" value={call.from_number} />
        <Row id="call-to" label="SĐT gọi tới" value={call.to_number} />
        <Row id="call-direction" label="Hướng" value={call.direction === 'outbound' ? 'Gọi ra' : 'Gọi đến'} />
        <Row id="call-when" label="Thời gian" value={`${formatLosAngeles(call.created_at)} (giờ Los Angeles)`} />
        <Row id="call-outcome" label="Kết quả" value={call.outcome_label} />
        <Row id="call-need" label="Nhu cầu" value={call.need_label || '—'} />
        <Row id="call-consent" label="Ghi âm" value={call.recording_consent ? 'Khách đã đồng ý ghi âm' : 'Khách chưa đồng ý ghi âm'} />
        {call.contact_id != null ? (
          <Pressable testID="call-open-contact" accessibilityRole="button" onPress={() => nav.navigate('ContactDetail', { id: call.contact_id as number })}>
            <Text style={typography.caption}>Liên hệ</Text>
            <Text style={styles.link}>{call.contact_name || 'Xem liên hệ'}</Text>
          </Pressable>
        ) : null}
        {call.appointment_id != null ? (
          <Pressable testID="call-open-appointment" accessibilityRole="button" onPress={() => nav.navigate('AppointmentDetail', { id: call.appointment_id as number })}>
            <Text style={typography.caption}>Lịch hẹn</Text>
            <Text style={styles.link}>{apptLabel}</Text>
          </Pressable>
        ) : null}
        <Row id="call-id" label="Mã cuộc gọi" value={call.call_id} />
        <Row id="call-summary" label="Tóm tắt" value={call.summary || '—'} />
        {call.transcript ? <Row id="call-transcript" label="Bản ghi cuộc gọi" value={call.transcript} /> : null}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, justifyContent: 'center', backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  pad: { padding: spacing.xl },
  gap: { gap: spacing.md },
  row: { gap: 2 },
  link: { ...typography.body, color: colors.bronze, fontWeight: '600', textDecorationLine: 'underline' },
  error: { color: colors.danger },
});
