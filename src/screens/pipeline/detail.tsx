// Chi tiết deal: đủ thông tin, liên hệ liên quan (→ ContactDetail của M3), đổi giai đoạn (PUT /api/deals/{id}).
// Server từ chối (vd 400 "Giai đoạn pipeline không hợp lệ.") → hiện đúng message của server, ở lại màn hình.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, NavigationProp, useRoute, RouteProp } from '@react-navigation/native';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Chip } from '../../components/Chip';
import { EmptyState } from '../../components/EmptyState';
import { errorMessage } from '../../api/auth';
import { Deal, Stage, getDeal, notifyDealsChanged, pipelineLabel, sideLabel, stagesForDeal, updateDealStage } from '../../api/deals';
import type { RootStackParamList } from '../../navigation';
import { formatDate } from '../../utils/date';
import { formatUSD } from '../../utils/money';
import { colors, spacing, typography } from '../../theme';

export function DealDetailScreen() {
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const { id } = useRoute<RouteProp<RootStackParamList, 'DealDetail'>>().params;
  const [deal, setDeal] = useState<Deal | null>(null);
  const [stages, setStages] = useState<Stage[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stageError, setStageError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async (mode: 'initial' | 'refresh' = 'initial') => {
    const n = ++seq.current;
    if (mode === 'initial') setLoading(true);
    else setRefreshing(true);
    try {
      const d = await getDeal(id);
      const st = await stagesForDeal(d);
      if (n !== seq.current) return;
      setDeal(d);
      setStages(st);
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

  const changeStage = async (stage: string) => {
    if (!deal || saving || stage === deal.stage) return;
    setSaving(true);
    setStageError(null);
    try {
      const updated = await updateDealStage(deal.id, stage);
      setDeal(updated);
      notifyDealsChanged();
    } catch (e) {
      setStageError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <View style={styles.center}><ActivityIndicator testID="deal-loading" color={colors.bronze} /></View>;
  if (!deal) {
    return (
      <View style={styles.flex}>
        <EmptyState title="Không tải được deal" hint={error ?? 'Đã có lỗi xảy ra.'} />
        <View style={styles.pad}><Button testID="deal-retry" title="Thử lại" onPress={() => void load()} /></View>
      </View>
    );
  }
  const stageLabelOf = stages.find((s) => s.id === deal.stage)?.label ?? deal.stage;
  const isRe = deal.pipeline === 'bat_dong_san';

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl testID="deal-refresh" refreshing={refreshing} onRefresh={() => void load('refresh')} tintColor={colors.bronze} />}
    >
      {error ? <Text testID="deal-error-banner" style={styles.error}>{error}</Text> : null}
      <Card style={styles.gap}>
        <Text testID="deal-title" style={typography.heading}>{deal.title}</Text>
        <Text style={styles.meta}>
          {pipelineLabel(deal.pipeline)}{isRe && sideLabel(deal.side) ? ` · ${sideLabel(deal.side)}` : ''} · <Text testID="deal-stage">{stageLabelOf}</Text>
        </Text>
        <Text testID="deal-contact-name" style={typography.body}>Khách hàng: {deal.contact_name || 'Chưa có'}</Text>
        <Text testID="deal-value" style={typography.body}>Giá trị: {formatUSD(deal.value)}</Text>
        <Text testID="deal-commission" style={typography.body}>Hoa hồng: {formatUSD(deal.commission)}</Text>
        {deal.expected_date ? <Text style={typography.body}>Ngày dự kiến: {formatDate(deal.expected_date)}</Text> : null}
        {deal.notes ? <Text style={typography.body}>Ghi chú: {deal.notes}</Text> : null}
        <Text style={typography.caption}>Tạo {formatDate(deal.created_at)} · Cập nhật {formatDate(deal.updated_at)}</Text>
      </Card>

      {deal.contact_id ? (
        <Button testID="deal-open-contact" variant="secondary" title="Xem liên hệ" onPress={() => nav.navigate('ContactDetail', { id: deal.contact_id })} />
      ) : null}

      <Text style={[typography.title, styles.section]}>Đổi giai đoạn</Text>
      <View style={styles.chips}>
        {stages.map((s) => (
          <Chip key={s.id} testID={`stage-opt-${s.id}`} label={s.label} selected={s.id === deal.stage} onPress={() => void changeStage(s.id)} />
        ))}
      </View>
      {saving ? <ActivityIndicator testID="stage-saving" color={colors.bronze} /> : null}
      {stageError ? <Text testID="stage-error" style={styles.error}>{stageError}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, justifyContent: 'center', backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  pad: { padding: spacing.xl },
  gap: { gap: spacing.xs },
  meta: { ...typography.caption, color: colors.bronze },
  section: { marginTop: spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  error: { color: colors.danger },
});
