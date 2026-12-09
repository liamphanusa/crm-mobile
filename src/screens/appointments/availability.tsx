// Xem lịch trống (M5, CHỈ XEM): chọn ngày (hôm nay → +13) + loại hẹn (từ /api/appointment-types) → slot từ
// /api/availability. Slot không bấm được, không có nút đặt, không gọi POST. Giờ mở/đóng + slot_min do server quyết định.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { EmptyState } from '../../components/EmptyState';
import { errorMessage } from '../../api/auth';
import { Availability, AppointmentType, getAppointmentTypes, getAvailability } from '../../api/appointments';
import { formatDate, formatDayMonth, nextDays, nowString } from '../../utils/date';
import { mergeSlots } from '../../utils/appointments';
import { colors, radius, spacing, typography } from '../../theme';

const DAYS = 14;

export function AvailabilityScreen() {
  const days = useMemo(() => nextDays(nowString(), DAYS), []);
  const [types, setTypes] = useState<AppointmentType[] | null>(null);
  const [typesError, setTypesError] = useState<string | null>(null);
  const [type, setType] = useState<string>('');
  const [date, setDate] = useState<string>(days[0] ?? '');
  const [av, setAv] = useState<Availability | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const loadTypes = useCallback(async () => {
    setTypesError(null);
    try {
      const t = await getAppointmentTypes();
      setTypes(t);
      setType((cur) => (t.some((x) => x.id === cur) ? cur : t[0]?.id ?? ''));
    } catch (e) {
      setTypesError(errorMessage(e));
    }
  }, []);
  useEffect(() => { void loadTypes(); }, [loadTypes]);

  const loadSlots = useCallback(async () => {
    if (!type || !date) return;
    const n = ++seq.current;
    setLoading(true);
    setError(null);
    setAv(null);
    try {
      const res = await getAvailability(date, type);
      if (n !== seq.current) return;
      setAv(res);
    } catch (e) {
      if (n !== seq.current) return;
      setError(errorMessage(e)); // 400 của server (ngày quá khứ / loại không mở) → nguyên message
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }, [type, date]);
  useEffect(() => { void loadSlots(); }, [loadSlots]);

  if (!types) {
    if (typesError) {
      return (
        <View style={styles.flex}>
          <EmptyState title="Không tải được loại lịch hẹn" hint={typesError} />
          <View style={styles.pad}><Button testID="avail-types-retry" title="Thử lại" onPress={() => void loadTypes()} /></View>
        </View>
      );
    }
    return <View style={styles.flex}><ActivityIndicator testID="avail-loading-types" color={colors.bronze} style={styles.loader} /></View>;
  }
  if (types.length === 0) return <EmptyState title="Chưa mở đặt lịch" hint="Hiện chưa có loại lịch hẹn nào đang mở." />;

  const slots = av ? mergeSlots(av) : [];

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
      <Text style={typography.title}>Loại lịch hẹn</Text>
      <View style={styles.chips}>
        {types.map((t) => <Chip key={t.id} testID={`type-${t.id}`} label={t.label} selected={t.id === type} onPress={() => setType(t.id)} />)}
      </View>

      <Text style={typography.title}>Ngày</Text>
      <View style={styles.chips}>
        {days.map((d) => <Chip key={d} testID={`day-${d}`} label={formatDayMonth(d)} selected={d === date} onPress={() => setDate(d)} />)}
      </View>

      <Text testID="avail-heading" style={[typography.heading, styles.section]}>{formatDate(date)}</Text>
      {av ? <Text testID="avail-hours" style={typography.caption}>Giờ làm việc {av.hours.open}–{av.hours.close} · mỗi {av.slot_min} phút · giờ Los Angeles</Text> : null}
      {loading ? <ActivityIndicator testID="avail-loading" color={colors.bronze} /> : null}
      {error ? (
        <View style={styles.gap}>
          <Text testID="avail-error" style={styles.error}>{error}</Text>
          <Button testID="avail-retry" variant="secondary" title="Thử lại" onPress={() => void loadSlots()} />
        </View>
      ) : null}
      {av && slots.length === 0 ? <Text testID="avail-empty" style={typography.body}>Không có khung giờ nào trong ngày này.</Text> : null}

      <View style={styles.slots}>
        {slots.map((s) => (
          <View key={s.time} testID={`slot-${s.time}`} accessibilityState={{ disabled: s.state !== 'free' }} style={[styles.slot, s.state === 'free' ? styles.free : styles.muted]}>
            <Text style={[styles.slotTime, s.state !== 'free' && styles.mutedText]}>{s.time}</Text>
            {s.state === 'booked' ? <Text style={styles.mutedText}>Đã đặt</Text> : null}
            {s.state === 'past' ? <Text style={styles.mutedText}>Đã qua</Text> : null}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  pad: { padding: spacing.xl },
  loader: { marginTop: spacing.xxl },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  section: { marginTop: spacing.md },
  gap: { gap: spacing.sm },
  error: { color: colors.danger },
  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  slot: { minWidth: 88, alignItems: 'center', paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1 },
  free: { backgroundColor: colors.card, borderColor: colors.bronze },
  muted: { backgroundColor: '#e8eaef', borderColor: colors.border },
  slotTime: { ...typography.body, fontWeight: '600' },
  mutedText: { ...typography.caption, color: colors.textMuted },
});
