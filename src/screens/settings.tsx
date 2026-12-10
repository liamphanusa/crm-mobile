// M9 — Cài đặt: tài khoản + gói, thông tin business, giờ/slot/loại hẹn, logo, quyền thông báo, đăng xuất.
// Contract: server.py GET/PUT /api/settings, POST/DELETE /api/settings/logo, GET /api/auth/status (không bịa field).
// Lỗi server 400 → hiện đúng thông điệp tiếng Việt của server, giữ nguyên dữ liệu đang nhập. 401 → client tự về đăng nhập.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Image, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useNavigation, NavigationProp } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import type { RootStackParamList } from '../navigation';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Field } from '../components/Field';
import { errorMessage, isValidEmail } from '../api/auth';
import { AuthExpired } from '../api/client';
import { BillingStatus, getBillingStatus } from '../api/billing';
import {
  ApptType,
  AuthStatus,
  SLOT_CHOICES,
  SettingsResponse,
  SettingsUpdate,
  TenantSettings,
  deleteLogo,
  getAuthStatus,
  getSettings,
  logoSource,
  putSettings,
  uploadLogo,
} from '../api/settings';
import { useAuth } from '../auth/AuthContext';
import { describeBilling } from './billing';
import { prepareLogo } from '../settings/logo';
import { EnableResult, PushPermission, enablePush, readPushPermission } from '../push/permission';
import { colors, radius, spacing, typography } from '../theme';

type Notice = { kind: 'ok' | 'error' | 'info'; text: string };
type Form = {
  display_name: string;
  contact_email: string;
  contact_phone: string;
  notify_email: string;
  open: string;
  close: string;
  slot: number;
  types: string[];
};

// Loại hẹn → module (khớp APPT_TYPES server). Loại xem nhà CHỈ hiện khi module BĐS bật (F24).
const TYPE_MODULE: Record<string, 'bao_hiem' | 'bat_dong_san'> = { tu_van_bao_hiem: 'bao_hiem', xem_nha: 'bat_dong_san' };
const FALLBACK_TYPES: ApptType[] = [
  { id: 'tu_van_bao_hiem', label: 'Tư vấn bảo hiểm' },
  { id: 'xem_nha', label: 'Xem nhà' },
];

export const moduleOn = (mods: TenantSettings['modules'] | undefined, m: 'bao_hiem' | 'bat_dong_san'): boolean =>
  m === 'bao_hiem' ? true : !!mods?.bat_dong_san;

/** Loại hẹn hiển thị/được chọn = loại thuộc module đang bật (giống effective_appt_types của server). */
export const visibleTypes = (types: ApptType[], mods: TenantSettings['modules'] | undefined): ApptType[] =>
  types.filter((t) => moduleOn(mods, TYPE_MODULE[t.id] ?? 'bao_hiem'));

const toForm = (s: TenantSettings): Form => ({
  display_name: s.display_name ?? '',
  contact_email: s.contact_email ?? '',
  contact_phone: s.contact_phone ?? '',
  notify_email: s.notify_email ?? '',
  open: String(s.booking_open_hour),
  close: String(s.booking_close_hour),
  slot: s.slot_min,
  types: [...(s.appointment_types_enabled ?? [])],
});

const hourOf = (v: string): number | null => (/^\d{1,2}$/.test(v.trim()) ? Number(v.trim()) : null);

/** Kiểm tra form trước khi gửi — thông điệp khớp validate_settings_update của server. Server vẫn là nơi quyết định cuối. */
export function validateForm(f: Form, visible: ApptType[]): { error: string } | { body: SettingsUpdate } {
  if (f.display_name.trim().length > 120) return { error: 'Tên hiển thị quá dài (tối đa 120 ký tự).' };
  if (f.contact_email.trim() && !isValidEmail(f.contact_email)) return { error: 'Địa chỉ email không hợp lệ.' };
  if (f.notify_email.trim() && !isValidEmail(f.notify_email)) return { error: 'Địa chỉ email không hợp lệ.' };
  if (f.notify_email.trim().length > 120) return { error: 'Địa chỉ email quá dài (tối đa 120 ký tự).' };
  if (f.contact_phone.trim().length > 30) return { error: 'Số điện thoại quá dài (tối đa 30 ký tự).' };
  const open = hourOf(f.open);
  const close = hourOf(f.close);
  if (open === null) return { error: 'Giờ mở cửa phải là số nguyên.' };
  if (close === null) return { error: 'Giờ đóng cửa phải là số nguyên.' };
  if (open < 0 || open > 22) return { error: 'Giờ mở cửa phải từ 0 đến 22.' };
  if (close < 1 || close > 23) return { error: 'Giờ đóng cửa phải từ 1 đến 23.' };
  if (open >= close) return { error: 'Giờ mở cửa phải sớm hơn giờ đóng cửa.' };
  if (!(SLOT_CHOICES as readonly number[]).includes(f.slot)) return { error: 'Thời lượng mỗi lượt hẹn phải là 15, 30, 60 hoặc 120 phút.' };
  const effective = visible.filter((t) => f.types.includes(t.id));
  if (effective.length === 0) return { error: 'Phải bật ít nhất một loại hẹn.' };
  return {
    body: {
      display_name: f.display_name.trim(),
      contact_email: f.contact_email.trim(),
      contact_phone: f.contact_phone.trim(),
      notify_email: f.notify_email.trim(),
      booking_open_hour: open,
      booking_close_hour: close,
      slot_min: f.slot,
      appointment_types_enabled: f.types,
    },
  };
}

const PERM_LABEL: Record<PushPermission, string> = {
  granted: 'Đã bật',
  undetermined: 'Chưa bật',
  denied: 'Đã bị từ chối',
  unknown: 'Không đọc được trạng thái',
};

function enableNotice(r: EnableResult): Notice {
  switch (r.kind) {
    case 'opened_settings':
      return { kind: 'info', text: 'Hãy bật Thông báo cho ứng dụng trong Cài đặt iPhone, rồi quay lại đây.' };
    case 'denied':
      return { kind: 'error', text: 'Quyền thông báo chưa được cấp. Bạn có thể bật trong Cài đặt iPhone.' };
    case 'error':
      return { kind: 'error', text: 'Không bật được thông báo. Vui lòng thử lại.' };
    case 'enabled':
      return r.push === 'error'
        ? { kind: 'error', text: 'Đã cấp quyền nhưng chưa đăng ký được thiết bị. Vui lòng thử lại sau.' }
        : { kind: 'ok', text: 'Đã bật thông báo.' };
  }
}

export function SettingsScreen() {
  const { signOut } = useAuth();
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [account, setAccount] = useState<AuthStatus | null>(null);
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [billing, setBilling] = useState<BillingStatus | null | 'error'>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<Notice | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoNotice, setLogoNotice] = useState<Notice | null>(null);
  const [logoVersion, setLogoVersion] = useState(0);
  const [perm, setPerm] = useState<PushPermission | null>(null);
  const [permBusy, setPermBusy] = useState(false);
  const [permNotice, setPermNotice] = useState<Notice | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const alive = useRef(true);
  // Khóa đồng bộ: state `saving`/`busy` chỉ cập nhật sau render, bấm đúp trong cùng 1 nhịp vẫn lọt qua.
  const lock = useRef({ save: false, logo: false, perm: false });

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const [s, a, b] = await Promise.allSettled([getSettings(), getAuthStatus(), getBillingStatus()]);
    if (!alive.current) return;
    if (s.status === 'fulfilled' && s.value?.settings && typeof s.value.settings === 'object') {
      setData(s.value);
      setForm(toForm(s.value.settings));
    } else if (s.status === 'fulfilled') {
      setLoadError('Dữ liệu cài đặt không hợp lệ. Vui lòng thử lại.');
    } else if (!(s.reason instanceof AuthExpired)) {
      setLoadError(errorMessage(s.reason));
    }
    if (a.status === 'fulfilled') setAccount(a.value);
    setBilling(b.status === 'fulfilled' ? b.value : 'error');
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Quyền push: đọc khi vào màn + mỗi lần app quay lại foreground (sau khi người dùng bật trong Cài đặt iPhone).
  useEffect(() => {
    const refresh = () => {
      void readPushPermission().then((p) => {
        if (alive.current) setPerm(p);
      });
    };
    refresh();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') refresh();
    });
    return () => sub.remove();
  }, []);

  const settings = data?.settings;
  const types = data?.types?.length ? data.types : FALLBACK_TYPES;
  const mods = settings?.modules ?? account?.modules;
  const visible = visibleTypes(types, mods);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => (f ? { ...f, [k]: v } : f));
    setSaveNotice(null);
  };
  const toggleType = (id: string, on: boolean) => {
    setForm((f) => (f ? { ...f, types: on ? Array.from(new Set([...f.types, id])) : f.types.filter((t) => t !== id) } : f));
    setSaveNotice(null);
  };

  const save = async () => {
    if (!form || lock.current.save) return;
    const v = validateForm(form, visible);
    if ('error' in v) {
      setSaveNotice({ kind: 'error', text: v.error });
      return;
    }
    lock.current.save = true;
    setSaving(true);
    setSaveNotice(null);
    try {
      const r = await putSettings(v.body);
      if (!alive.current) return;
      setData(r);
      setForm(toForm(r.settings));
      setSaveNotice({ kind: 'ok', text: 'Đã lưu' });
    } catch (e) {
      if (!alive.current || e instanceof AuthExpired) return; // 401: đã về đăng nhập; form giữ nguyên khi lỗi khác
      setSaveNotice({ kind: 'error', text: errorMessage(e) });
    } finally {
      lock.current.save = false;
      if (alive.current) setSaving(false);
    }
  };

  const pickLogo = async () => {
    if (lock.current.logo) return;
    lock.current.logo = true;
    setLogoBusy(true);
    setLogoNotice(null);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 1 });
      if (res.canceled || !res.assets?.[0]) return;
      const prep = prepareLogo(res.assets[0]);
      if (!prep.ok) {
        setLogoNotice({ kind: 'error', text: prep.error });
        return;
      }
      const r = await uploadLogo(prep.dataUrl);
      if (!alive.current) return;
      setData((d) => (d ? { ...d, settings: { ...d.settings, logo_url: r.logo_url } } : d));
      setLogoVersion((n) => n + 1);
      setLogoNotice({ kind: 'ok', text: 'Đã lưu logo' });
    } catch (e) {
      if (alive.current && !(e instanceof AuthExpired)) setLogoNotice({ kind: 'error', text: errorMessage(e) });
    } finally {
      lock.current.logo = false;
      if (alive.current) setLogoBusy(false);
    }
  };

  const removeLogo = () => {
    Alert.alert('Xóa logo?', 'Logo sẽ bị gỡ khỏi trang đặt lịch và email.', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Xóa',
        style: 'destructive',
        onPress: async () => {
          if (lock.current.logo) return;
          lock.current.logo = true;
          setLogoBusy(true);
          setLogoNotice(null);
          try {
            const r = await deleteLogo();
            if (!alive.current) return;
            setData((d) => (d ? { ...d, settings: { ...d.settings, logo_url: r.logo_url } } : d));
            setLogoVersion((n) => n + 1);
            setLogoNotice({ kind: 'ok', text: 'Đã xóa logo' });
          } catch (e) {
            if (alive.current && !(e instanceof AuthExpired)) setLogoNotice({ kind: 'error', text: errorMessage(e) });
          } finally {
            lock.current.logo = false;
            if (alive.current) setLogoBusy(false);
          }
        },
      },
    ]);
  };

  const turnOnPush = async () => {
    if (lock.current.perm) return;
    lock.current.perm = true;
    setPermBusy(true);
    setPermNotice(null);
    const r = await enablePush();
    const next = await readPushPermission();
    lock.current.perm = false;
    if (!alive.current) return;
    setPermNotice(enableNotice(r));
    setPerm(next);
    setPermBusy(false);
  };

  const logoutButton = (
    <Button
      testID="logout"
      variant="secondary"
      disabled={signingOut}
      title={signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
      onPress={async () => {
        setSigningOut(true);
        await signOut(); // màn bị gỡ sau khi về guest
      }}
    />
  );

  const noticeText = (n: Notice | null, testID: string) =>
    n ? (
      <Text testID={testID} style={[typography.body, { color: n.kind === 'error' ? colors.danger : n.kind === 'ok' ? colors.success : colors.textMuted }]}>
        {n.text}
      </Text>
    ) : null;

  if (loading && !data) {
    return (
      <View style={styles.wrap}>
        <ActivityIndicator testID="settings-loading" color={colors.bronze} style={styles.loader} />
        <Card style={styles.errCard}>{logoutButton}</Card>
      </View>
    );
  }
  if (!data || !form || !settings) {
    return (
      <View style={styles.wrap}>
        <Card testID="settings-load-error" style={styles.errCard}>
          <Text style={typography.title}>Không tải được cài đặt</Text>
          <Text style={typography.body}>{loadError ?? 'Đã có lỗi xảy ra.'}</Text>
          <Button testID="settings-retry" title="Thử lại" onPress={() => void load()} />
        </Card>
        <Card style={styles.errCard}>
          <Button testID="open-billing" variant="secondary" title="Gói & thanh toán" onPress={() => nav.navigate('Billing')} />
          {logoutButton}
        </Card>
      </View>
    );
  }

  const b = billing && billing !== 'error' ? describeBilling(billing.billing) : null;
  const logoUri = logoSource(settings.logo_url, logoVersion);
  const shownName = settings.display_name || settings.business_name || account?.tenant || data.tenant;

  return (
    <ScrollView testID="settings-scroll" style={styles.wrap} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Card>
        <Text style={typography.caption}>Tài khoản</Text>
        <Text testID="account-name" style={[typography.heading, styles.gapTop]}>{shownName}</Text>
        {account?.email ? <Text testID="account-email" style={typography.body}>{account.email}</Text> : null}
        <View style={styles.divider} />
        <Text style={typography.caption}>Gói của bạn</Text>
        {b ? (
          <>
            <Text testID="plan-status" style={[typography.title, styles.gapTop]}>{b.title}</Text>
            {b.detail ? <Text testID="plan-detail" style={typography.body}>{b.detail}</Text> : null}
          </>
        ) : (
          <Text testID="plan-status" style={[typography.body, styles.gapTop]}>
            {billing === 'error' ? 'Không tải được thông tin gói.' : 'Đang tải…'}
          </Text>
        )}
        <Text style={typography.caption}>$9.99/tháng, tự gia hạn</Text>
        <View style={styles.gapTop}>
          <Button testID="open-billing" variant="secondary" title="Gói & thanh toán" onPress={() => nav.navigate('Billing')} />
        </View>
      </Card>

      <Card style={styles.group}>
        <Text style={typography.title}>Thông tin doanh nghiệp</Text>
        <Field testID="f-display-name" label="Tên hiển thị" value={form.display_name} onChangeText={(v) => set('display_name', v)} maxLength={120} />
        <Field testID="f-contact-email" label="Email liên hệ" value={form.contact_email} onChangeText={(v) => set('contact_email', v)} keyboardType="email-address" autoCapitalize="none" />
        <Field testID="f-contact-phone" label="Số điện thoại liên hệ" value={form.contact_phone} onChangeText={(v) => set('contact_phone', v)} keyboardType="phone-pad" maxLength={30} />
        <Field testID="f-notify-email" label="Email nhận thông báo đặt lịch" hint="Để trống thì dùng email liên hệ." value={form.notify_email} onChangeText={(v) => set('notify_email', v)} keyboardType="email-address" autoCapitalize="none" />
      </Card>

      <Card style={styles.group}>
        <Text style={typography.title}>Lịch hẹn</Text>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Field testID="f-open" label="Giờ mở cửa (0–22)" value={form.open} onChangeText={(v) => set('open', v)} keyboardType="number-pad" maxLength={2} />
          </View>
          <View style={styles.flex}>
            <Field testID="f-close" label="Giờ đóng cửa (1–23)" value={form.close} onChangeText={(v) => set('close', v)} keyboardType="number-pad" maxLength={2} />
          </View>
        </View>
        <Text style={typography.caption}>Thời lượng mỗi lượt hẹn</Text>
        <View style={styles.chips}>
          {SLOT_CHOICES.map((m) => {
            const on = form.slot === m;
            return (
              <Pressable
                key={m}
                testID={`slot-${m}`}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => set('slot', m)}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{m} phút</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={typography.caption}>Loại hẹn nhận đặt lịch</Text>
        {visible.map((t) => (
          <View key={t.id} style={styles.switchRow}>
            <Text style={[typography.body, styles.flex]}>{t.label}</Text>
            <Switch
              testID={`type-${t.id}`}
              accessibilityLabel={t.label}
              value={form.types.includes(t.id)}
              onValueChange={(v) => toggleType(t.id, v)}
              trackColor={{ true: colors.bronze, false: colors.border }}
            />
          </View>
        ))}
        {noticeText(saveNotice, 'save-notice')}
        <Button testID="save-settings" title={saving ? 'Đang lưu…' : 'Lưu thay đổi'} disabled={saving} onPress={() => void save()} />
      </Card>

      <Card style={styles.group}>
        <Text style={typography.title}>Logo</Text>
        {logoUri ? (
          <Image testID="logo-image" source={{ uri: logoUri }} style={styles.logo} resizeMode="contain" accessibilityLabel="Logo hiện tại" />
        ) : (
          <Text testID="logo-empty" style={typography.body}>Chưa có logo.</Text>
        )}
        <Text style={typography.caption}>PNG, JPG, GIF hoặc WebP, tối đa 2 MB.</Text>
        {noticeText(logoNotice, 'logo-notice')}
        <Button testID="logo-upload" variant="secondary" disabled={logoBusy} title={logoBusy ? 'Đang xử lý…' : logoUri ? 'Đổi logo' : 'Tải logo lên'} onPress={() => void pickLogo()} />
        {logoUri ? <Button testID="logo-delete" variant="secondary" disabled={logoBusy} title="Xóa logo" onPress={removeLogo} /> : null}
      </Card>

      <Card style={styles.group}>
        <Text style={typography.title}>Thông báo đẩy</Text>
        <Text testID="push-status" style={typography.body}>{perm ? PERM_LABEL[perm] : 'Đang kiểm tra…'}</Text>
        {perm === 'denied' ? <Text style={typography.caption}>Bạn đã từ chối thông báo. Bật lại trong Cài đặt iPhone → Thông báo.</Text> : null}
        {noticeText(permNotice, 'push-notice')}
        {perm && perm !== 'granted' ? (
          <Button testID="push-enable" disabled={permBusy} title={perm === 'denied' ? 'Mở Cài đặt iPhone' : 'Bật thông báo'} onPress={() => void turnOnPush()} />
        ) : null}
      </Card>

      <Card>{logoutButton}</Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.xl, gap: spacing.lg },
  loader: { marginTop: spacing.xxl },
  errCard: { margin: spacing.xl, marginBottom: 0, gap: spacing.md },
  group: { gap: spacing.md },
  gapTop: { marginTop: spacing.xs },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md },
  flex: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  chipOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { fontSize: 14, color: colors.text },
  chipTextOn: { color: colors.textOnNavy, fontWeight: '600' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  logo: { width: 96, height: 96, borderRadius: radius.md, backgroundColor: colors.background },
});
