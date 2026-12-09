// Tab "Liên hệ": danh sách + tìm kiếm (server hỗ trợ q không dấu) + kéo để làm mới.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation, NavigationProp } from '@react-navigation/native';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { errorMessage } from '../../api/auth';
import { Contact, listContacts, onContactsChanged, segmentLabel, stageLabel } from '../../api/contacts';
import type { RootStackParamList } from '../../navigation';
import { colors, radius, spacing, typography } from '../../theme';

export const SEARCH_DEBOUNCE_MS = 300;

export function ContactsListScreen() {
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0); // chỉ nhận kết quả của lần gọi mới nhất (tránh kết quả cũ ghi đè)
  const queryRef = useRef('');
  queryRef.current = query;

  const load = useCallback(async (q: string, mode: 'initial' | 'refresh' | 'silent' = 'initial') => {
    const id = ++seq.current;
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const data = await listContacts(q);
      if (id !== seq.current) return;
      setItems(data);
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

  // Tìm kiếm có debounce; lần đầu (query rỗng) tải ngay.
  useEffect(() => {
    const t = setTimeout(() => void load(query), query ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(t);
  }, [query, load]);

  // Sau khi thêm/sửa ở màn khác → tải lại âm thầm theo ô tìm kiếm hiện tại.
  useEffect(() => onContactsChanged(() => void load(queryRef.current, 'silent')), [load]);

  const searching = query.trim().length > 0;

  return (
    <View style={styles.wrap}>
      <View style={styles.top}>
        <TextInput
          testID="contacts-search"
          accessibilityLabel="Tìm liên hệ"
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => void load(query)}
          placeholder="Tìm theo tên, số điện thoại, email…"
          placeholderTextColor={colors.textMuted}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
        />
        <Button testID="contacts-add" title="+ Thêm" onPress={() => nav.navigate('ContactForm', {})} />
      </View>
      {loading ? (
        <ActivityIndicator testID="contacts-loading" color={colors.bronze} style={styles.loader} />
      ) : error && items.length === 0 ? (
        <View style={styles.flex}>
          <EmptyState title="Không tải được liên hệ" hint={error} />
          <View style={styles.retry}>
            <Button testID="contacts-retry" title="Thử lại" onPress={() => void load(query)} />
          </View>
        </View>
      ) : (
        <FlatList
          testID="contacts-list"
          data={items}
          keyExtractor={(c) => String(c.id)}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl testID="contacts-refresh" refreshing={refreshing} onRefresh={() => void load(query, 'refresh')} tintColor={colors.bronze} />}
          ListHeaderComponent={error ? <Text testID="contacts-error-banner" style={styles.banner}>{error}</Text> : undefined}
          ListEmptyComponent={
            searching ? (
              <EmptyState title="Không tìm thấy" hint="Không có liên hệ nào khớp. Thử tên, số điện thoại hoặc email khác." />
            ) : (
              <EmptyState title="Chưa có liên hệ" hint="Bấm “+ Thêm” để tạo liên hệ đầu tiên của bạn." />
            )
          }
          renderItem={({ item }) => (
            <Pressable testID={`contact-${item.id}`} accessibilityRole="button" onPress={() => nav.navigate('ContactDetail', { id: item.id })}>
              <Card style={styles.row}>
                <Text style={typography.title}>{item.name}</Text>
                {item.phone ? <Text style={typography.body}>{item.phone}</Text> : null}
                {item.email ? <Text style={typography.caption}>{item.email}</Text> : null}
                <Text style={styles.meta}>
                  {segmentLabel(item.segment)} · {stageLabel(item.lead_stage)}
                </Text>
              </Card>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { flex: 1, backgroundColor: colors.background },
  top: { padding: spacing.lg, gap: spacing.sm },
  search: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, fontSize: 15, color: colors.text, backgroundColor: colors.card },
  loader: { marginTop: spacing.xxl },
  listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md, flexGrow: 1 },
  row: { gap: 2 },
  meta: { ...typography.caption, color: colors.bronze, marginTop: spacing.xs },
  retry: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xl },
  banner: { color: colors.danger, marginBottom: spacing.sm },
});
