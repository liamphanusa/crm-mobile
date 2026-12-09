// Chi tiết liên hệ + timeline giao tiếp + nút gọi/nhắn/email (Linking).
// Server chỉ có /api/contacts/{id}/timeline (timeline_events; lịch hẹn & cuộc gọi AI đã được server ghi
// vào timeline dưới dạng sự kiện) — không có endpoint lịch hẹn/cuộc gọi theo liên hệ, nên chỉ hiện timeline.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, NavigationProp, useRoute, RouteProp } from '@react-navigation/native';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { errorMessage } from '../../api/auth';
import { Contact, TimelineEvent, getContact, getTimeline, onContactsChanged, segmentLabel, stageLabel } from '../../api/contacts';
import type { RootStackParamList } from '../../navigation';
import { colors, spacing, typography } from '../../theme';

const KIND_LABELS: Record<string, string> = {
  ghi_chu: 'Ghi chú', goi_dien: 'Gọi điện', nhan_tin: 'Nhắn tin', email: 'Email', hen: 'Lịch hẹn', zalo: 'Zalo', messenger: 'Messenger',
};
export const kindLabel = (k: string): string => KIND_LABELS[k] ?? k;

/** Giữ chữ số và dấu + đầu số để tel:/sms: hoạt động. */
export const dialable = (phone: string): string => {
  const t = phone.trim();
  return (t.startsWith('+') ? '+' : '') + t.replace(/\D/g, '');
};

export function ContactDetailScreen() {
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const { id } = useRoute<RouteProp<RootStackParamList, 'ContactDetail'>>().params;
  const [contact, setContact] = useState<Contact | null>(null);
  const [events, setEvents] = useState<TimelineEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [timelineError, setTimelineError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  const load = useCallback(async (silent = false) => {
    const n = ++seq.current;
    if (!silent) setLoading(true);
    const [c, t] = await Promise.allSettled([getContact(id), getTimeline(id)]);
    if (n !== seq.current) return;
    if (c.status === 'fulfilled') {
      setContact(c.value);
      setError(null);
    } else {
      setError(errorMessage(c.reason));
    }
    if (t.status === 'fulfilled') {
      setEvents(t.value);
      setTimelineError(null);
    } else {
      setTimelineError(errorMessage(t.reason));
    }
    setLoading(false);
  }, [id]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => onContactsChanged(() => void load(true)), [load]);

  const open = (url: string) => { Linking.openURL(url).catch(() => undefined); };

  if (loading) return <View style={styles.center}><ActivityIndicator testID="detail-loading" color={colors.bronze} /></View>;
  if (!contact) {
    return (
      <View style={styles.flex}>
        <EmptyState title="Không tải được liên hệ" hint={error ?? 'Đã có lỗi xảy ra.'} />
        <View style={styles.pad}><Button testID="detail-retry" title="Thử lại" onPress={() => void load()} /></View>
      </View>
    );
  }
  const custom = Object.entries(contact.custom_fields ?? {});
  const phone = contact.phone?.trim();
  const email = contact.email?.trim();

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
      <Card style={styles.gap}>
        <Text testID="detail-name" style={typography.heading}>{contact.name}</Text>
        <Text style={styles.meta}>{segmentLabel(contact.segment)} · {stageLabel(contact.lead_stage)}</Text>
        {phone ? <Text style={typography.body}>Điện thoại: {phone}</Text> : null}
        {email ? <Text style={typography.body}>Email: {email}</Text> : null}
        {contact.lead_source ? <Text style={typography.body}>Nguồn: {contact.lead_source}</Text> : null}
        {contact.tags ? <Text style={typography.body}>Tag: {contact.tags}</Text> : null}
        <Text style={typography.body}>Đồng ý nhận SMS: {Number(contact.consent_sms) ? 'Có' : 'Chưa'}</Text>
        {contact.notes ? <Text style={typography.body}>Ghi chú: {contact.notes}</Text> : null}
        {custom.map(([k, v]) => (
          <Text key={k} style={typography.body}>{k}: {typeof v === 'string' ? v : JSON.stringify(v)}</Text>
        ))}
      </Card>

      {phone || email ? (
        <View style={styles.actions}>
          {phone ? <Button testID="action-call" title="Gọi điện" onPress={() => open(`tel:${dialable(phone)}`)} /> : null}
          {phone ? <Button testID="action-sms" variant="secondary" title="Nhắn tin" onPress={() => open(`sms:${dialable(phone)}`)} /> : null}
          {email ? <Button testID="action-email" variant="secondary" title="Gửi email" onPress={() => open(`mailto:${email}`)} /> : null}
        </View>
      ) : null}
      <Button testID="detail-edit" variant="secondary" title="Sửa liên hệ" onPress={() => nav.navigate('ContactForm', { id: contact.id })} />

      <Text style={[typography.title, styles.section]}>Lịch sử giao tiếp</Text>
      {timelineError ? (
        <View>
          <Text testID="timeline-error" style={styles.error}>{timelineError}</Text>
          <Button testID="timeline-retry" variant="secondary" title="Thử lại" onPress={() => void load(true)} />
        </View>
      ) : events && events.length === 0 ? (
        <Text testID="timeline-empty" style={typography.caption}>Chưa có hoạt động nào với liên hệ này.</Text>
      ) : (
        (events ?? []).map((ev) => (
          <Card key={ev.id} style={styles.event}>
            <Text style={styles.meta}>
              {kindLabel(ev.kind)}{ev.from_customer ? ' · Khách gửi' : ''} · {ev.created_at}
            </Text>
            <Text testID={`event-${ev.id}`} style={typography.body}>{ev.body}</Text>
          </Card>
        ))
      )}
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
  actions: { gap: spacing.sm },
  section: { marginTop: spacing.md },
  event: { gap: 2 },
  error: { color: colors.danger, marginBottom: spacing.sm },
});
