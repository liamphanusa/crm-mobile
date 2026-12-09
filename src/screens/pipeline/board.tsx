// Tab "Pipeline": board bảo hiểm + board BĐS (chỉ khi module bat_dong_san bật), nhóm deal theo giai đoạn
// đúng thứ tự danh sách giai đoạn của server. Kéo để làm mới; lỗi khi đã có dữ liệu → giữ dữ liệu cũ + banner.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, NavigationProp } from '@react-navigation/native';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Chip } from '../../components/Chip';
import { EmptyState } from '../../components/EmptyState';
import { Modules, errorMessage, fetchModules } from '../../api/auth';
import { Deal, Side, Stage, getInsuranceStages, getRealEstateStages, listDeals, onDealsChanged, sideLabel } from '../../api/deals';
import type { RootStackParamList } from '../../navigation';
import { formatDate } from '../../utils/date';
import { formatUSD } from '../../utils/money';
import { colors, radius, spacing, typography } from '../../theme';

type Data = {
  modules: Modules;
  deals: Deal[];
  insurance: Stage[];
  re: Record<Side, Stage[]>;
};

/** Nhóm deal theo thứ tự giai đoạn của server; giai đoạn trống vẫn có mặt (số 0). Deal có giai đoạn lạ → nhóm "Khác". */
export function groupByStage(stages: Stage[], deals: Deal[]): { stage: Stage; deals: Deal[] }[] {
  const known = new Set(stages.map((s) => s.id));
  const groups = stages.map((stage) => ({ stage, deals: deals.filter((d) => d.stage === stage.id) }));
  const other = deals.filter((d) => !known.has(d.stage));
  if (other.length) groups.push({ stage: { id: '__khac', label: 'Khác' }, deals: other });
  return groups;
}

function Board({ id, stages, deals, onOpen }: { id: string; stages: Stage[]; deals: Deal[]; onOpen: (d: Deal) => void }) {
  return (
    <View testID={`board-${id}`} style={styles.board}>
      {groupByStage(stages, deals).map(({ stage, deals: ds }) => (
        <View key={stage.id} testID={`stage-${id}-${stage.id}`} style={styles.stage}>
          <View style={styles.stageHead}>
            <Text style={typography.title}>{stage.label}</Text>
            <Text testID={`count-${id}-${stage.id}`} style={styles.count}>{ds.length}</Text>
          </View>
          {ds.length === 0 ? (
            <Text style={typography.caption}>Trống</Text>
          ) : (
            ds.map((d) => (
              <Pressable key={d.id} testID={`deal-${d.id}`} accessibilityRole="button" onPress={() => onOpen(d)}>
                <Card style={styles.deal}>
                  <Text style={typography.title}>{d.title}</Text>
                  <Text style={typography.body}>{d.contact_name || 'Chưa có khách hàng'}</Text>
                  <Text style={styles.money}>{formatUSD(d.value)}</Text>
                  <Text style={typography.caption}>Cập nhật {formatDate(d.updated_at)}</Text>
                </Card>
              </Pressable>
            ))
          )}
        </View>
      ))}
    </View>
  );
}

export function PipelineScreen() {
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [side, setSide] = useState<Side>('mua');
  const seq = useRef(0);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'silent' = 'initial') => {
    const id = ++seq.current;
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const [modules, insurance, deals] = await Promise.all([fetchModules(), getInsuranceStages(), listDeals()]);
      const re: Record<Side, Stage[]> = { mua: [], ban: [] };
      // F24: tắt module vẫn xem được deal BĐS cũ (không khóa dữ liệu) → tải giai đoạn nếu module bật HOẶC còn deal BĐS.
      if (modules.bat_dong_san || deals.some((d) => d.pipeline === 'bat_dong_san')) [re.mua, re.ban] = await Promise.all([getRealEstateStages('mua'), getRealEstateStages('ban')]);
      if (id !== seq.current) return;
      setData({ modules, deals, insurance, re });
      setError(null);
    } catch (e) {
      if (id !== seq.current) return;
      setError(errorMessage(e));
    } finally {
      if (id === seq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => onDealsChanged(() => void load('silent')), [load]);

  if (loading) return <View style={styles.wrap}><ActivityIndicator testID="pipeline-loading" color={colors.bronze} style={styles.loader} /></View>;
  if (!data) {
    return (
      <View style={styles.wrap}>
        <EmptyState title="Không tải được pipeline" hint={error ?? 'Đã có lỗi xảy ra.'} />
        <View style={styles.retry}><Button testID="pipeline-retry" title="Thử lại" onPress={() => void load()} /></View>
      </View>
    );
  }

  const open = (d: Deal) => nav.navigate('DealDetail', { id: d.id });
  const insuranceDeals = data.deals.filter((d) => (d.pipeline || 'bao_hiem') === 'bao_hiem');
  const reDeals = data.deals.filter((d) => d.pipeline === 'bat_dong_san' && (d.side || 'mua') === side);
  const hasRe = data.deals.some((d) => d.pipeline === 'bat_dong_san');
  const reOn = data.modules.bat_dong_san;
  // Module tắt + không có deal BĐS → không hiện chữ/mục BĐS nào (F24). Module tắt nhưng còn deal cũ → chỉ để xem.
  const showRe = reOn || hasRe;

  return (
    <ScrollView
      testID="pipeline-scroll"
      style={styles.wrap}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl testID="pipeline-refresh" refreshing={refreshing} onRefresh={() => void load('refresh')} tintColor={colors.bronze} />}
    >
      {error ? <Text testID="pipeline-error-banner" style={styles.banner}>{error}</Text> : null}

      <Text style={typography.heading}>Bảo hiểm</Text>
      {data.insurance.length === 0 && insuranceDeals.length === 0 ? (
        <Text testID="insurance-empty" style={typography.caption}>Chưa có deal bảo hiểm nào.</Text>
      ) : (
        <Board id="bao_hiem" stages={data.insurance} deals={insuranceDeals} onOpen={open} />
      )}

      {showRe ? (
        <>
          <Text style={[typography.heading, styles.section]}>Bất động sản</Text>
          {!reOn ? <Text testID="re-off-hint" style={typography.caption}>Mảng bất động sản đang tắt — chỉ xem các deal đã có. Bật lại trong Cài đặt để tạo deal mới.</Text> : null}
          <View style={styles.sides}>
            {(['mua', 'ban'] as Side[]).map((s) => (
              <Chip key={s} testID={`side-${s}`} label={sideLabel(s)} selected={side === s} onPress={() => setSide(s)} />
            ))}
          </View>
          <Board id={`bat_dong_san-${side}`} stages={data.re[side]} deals={reDeals} onOpen={open} />
        </>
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
  section: { marginTop: spacing.lg },
  sides: { flexDirection: 'row', gap: spacing.sm },
  board: { gap: spacing.lg },
  stage: { gap: spacing.sm },
  stageHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  count: { ...typography.caption, color: colors.textOnNavy, backgroundColor: colors.navy, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2, overflow: 'hidden' },
  deal: { gap: 2 },
  money: { ...typography.title, color: colors.bronze },
});
