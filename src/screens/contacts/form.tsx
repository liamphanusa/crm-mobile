// Thêm / sửa liên hệ. Field + enum khớp validate_contact của server; lỗi server hiện nguyên message.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useNavigation, NavigationProp, useRoute, RouteProp } from '@react-navigation/native';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { EmptyState } from '../../components/EmptyState';
import { Field } from '../../components/Field';
import { errorMessage } from '../../api/auth';
import {
  ContactInput, FieldErrors, LEAD_STAGES, SEGMENTS, contactToInput, createContact, emptyContactInput, getContact,
  notifyContactsChanged, updateContact, validateContactInput,
} from '../../api/contacts';
import type { RootStackParamList } from '../../navigation';
import { colors, spacing, typography } from '../../theme';

export function ContactFormScreen() {
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const { id } = useRoute<RouteProp<RootStackParamList, 'ContactForm'>>().params ?? {};
  const editing = id !== undefined;
  const [form, setForm] = useState<ContactInput>(emptyContactInput());
  const [loading, setLoading] = useState(editing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    nav.setOptions?.({ title: editing ? 'Sửa liên hệ' : 'Thêm liên hệ' });
  }, [nav, editing]);

  const loadExisting = React.useCallback(async () => {
    if (id === undefined) return;
    setLoading(true);
    try {
      setForm(contactToInput(await getContact(id)));
      setLoadError(null);
    } catch (e) {
      setLoadError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [id]);
  useEffect(() => { void loadExisting(); }, [loadExisting]);

  const set = <K extends keyof ContactInput>(k: K, v: ContactInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    if (saving) return;
    const errs = validateContactInput(form);
    setErrors(errs);
    setServerError(null);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      if (editing) await updateContact(id as number, form);
      else await createContact(form);
      notifyContactsChanged();
      nav.goBack();
    } catch (e) {
      setServerError(errorMessage(e));
      setSaving(false);
    }
  };

  if (loading) return <View style={styles.center}><ActivityIndicator testID="form-loading" color={colors.bronze} /></View>;
  if (loadError) {
    return (
      <View style={styles.flex}>
        <EmptyState title="Không tải được liên hệ" hint={loadError} />
        <View style={styles.pad}><Button testID="form-retry" title="Thử lại" onPress={() => void loadExisting()} /></View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Field testID="f-name" label="Tên *" value={form.name} onChangeText={(v) => set('name', v)} autoCapitalize="words" />
        {errors.name ? <Text testID="err-name" style={styles.error}>{errors.name}</Text> : null}
        <Field testID="f-phone" label="Số điện thoại" value={form.phone} onChangeText={(v) => set('phone', v)} keyboardType="phone-pad" />
        <Field testID="f-email" label="Email" value={form.email} onChangeText={(v) => set('email', v)} keyboardType="email-address" autoCapitalize="none" />
        {errors.email ? <Text testID="err-email" style={styles.error}>{errors.email}</Text> : null}

        <Text style={styles.label}>Mảng</Text>
        <View style={styles.chips}>
          {SEGMENTS.map((s) => <Chip key={s.id} testID={`seg-${s.id}`} label={s.label} selected={form.segment === s.id} onPress={() => set('segment', s.id)} />)}
        </View>
        {errors.segment ? <Text testID="err-segment" style={styles.error}>{errors.segment}</Text> : null}

        <Text style={styles.label}>Giai đoạn lead</Text>
        <View style={styles.chips}>
          {LEAD_STAGES.map((s) => <Chip key={s.id} testID={`stage-${s.id}`} label={s.label} selected={form.lead_stage === s.id} onPress={() => set('lead_stage', s.id)} />)}
        </View>
        {errors.lead_stage ? <Text testID="err-stage" style={styles.error}>{errors.lead_stage}</Text> : null}

        <Field testID="f-source" label="Nguồn" value={form.lead_source} onChangeText={(v) => set('lead_source', v)} />
        <Field testID="f-tags" label="Tag" hint="Cách nhau bằng dấu phẩy" value={form.tags} onChangeText={(v) => set('tags', v)} autoCapitalize="none" />
        <Field testID="f-notes" label="Ghi chú" value={form.notes} onChangeText={(v) => set('notes', v)} multiline style={styles.notes} autoCorrect />

        <View style={styles.switchRow}>
          <Text style={[typography.body, styles.flex]}>Khách đã đồng ý nhận SMS</Text>
          <Switch testID="f-consent" value={form.consent_sms} onValueChange={(v) => set('consent_sms', v)} trackColor={{ true: colors.bronze }} />
        </View>

        {serverError ? <Text testID="form-error" style={styles.error}>{serverError}</Text> : null}
        <Button testID="form-submit" disabled={saving} title={saving ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : 'Tạo liên hệ'} onPress={submit} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, justifyContent: 'center', backgroundColor: colors.background },
  pad: { padding: spacing.xl },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  label: { ...typography.caption, fontWeight: '600', color: colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  notes: { minHeight: 80, textAlignVertical: 'top' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  error: { color: colors.danger, fontSize: 13 },
});
