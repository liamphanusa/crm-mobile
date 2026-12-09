// Tab "Cuộc gọi" (M6): nhật ký cuộc gọi AI, đúng thứ tự server trả (mới nhất trước). Chỉ xem.
// Kéo để làm mới; lỗi khi đã có dữ liệu → giữ dữ liệu cũ + banner.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, NavigationProp } from '@react-navigation/native';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Chip } from '../../components/Chip';
import { EmptyState } from '../../components/EmptyState';
import { errorMessage } from '../../api/auth';
import { RetellCall, listCalls } from '../../api/calls';
import type { RootStackParamList } from '../../navigation';
import { formatLosAngeles } from '../../utils/date';
import { colors, spacing, typography } from '../../theme';

export function CallsScreen() {
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const [items, setItems] = useState<RetellCall[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (mode: 'initial' | 'refresh' = 'initial') => {
    const n = ++seq.current;
    if (mode === 'initial') setLoading(true);
    else setRefreshing(true);
    try {
      const list = await listCalls();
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

  if (loading) return <View style={styles.wrap}><ActivityIndicator testID="calls-loading" color={colors.bronze} style={styles.loader} /></View>;
  if (!items) {
    return (
      <View style={styles.wrap}>
        <EmptyState title="Không tải được cuộc gọi" hint={error ?? 'Đã có lỗi xảy ra.'} />
        <View style={styles.retry}><Button testID="calls-retry" title="Thử lại" onPress={() => void load()} /></View>
      </View>
    );
  }

  return (
    <ScrollView
      testID="calls-scroll"
      style={styles.wrap}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl testID="calls-refresh" refreshing={refreshing} onRefresh={() => void load('refresh')} tintColor={colors.bronze} />}
    >
      {error ? <Text testID="calls-error-banner" style={styles.banner}>{error}</Text> : null}
      {items.length === 0 ? (
        <Text testID="calls-empty" style={[typography.body, styles.muted]}>Chưa có cuộc gọi. Nhật ký cuộc gọi của trợ lý AI sẽ hiện ở đây.</Text>
      ) : null}
      {items.map((c) => (
        <Pressable key={c.id} testID={`call-${c.id}`} accessibilityRole="button" onPress={() => nav.navigate('CallDetail', { id: c.id })}>
          <Card style={styles.item}>
            <Text style={typography.title}>{c.contact_name || c.from_number}</Text>
            {c.contact_name ? <Text style={typography.body}>{c.from_number}</Text> : null}
            <Text style={styles.time}>{formatLosAngeles(c.created_at)} (giờ Los Angeles)</Text>
            <View style={styles.chips}>
              <Chip label={c.outcome_label} />
              {c.need_label ? <Chip label={c.need_label} /> : null}
            </View>
            {c.appointment_id != null ? <Text testID={`call-booked-${c.id}`} style={styles.booked}>Đã đặt lịch</Text> : null}
          </Card>
        </Pressable>
      ))}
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
  item: { gap: spacing.xs },
  time: { ...typography.caption, color: colors.bronze, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  booked: { ...typography.caption, color: colors.bronze, fontWeight: '600' },
});
