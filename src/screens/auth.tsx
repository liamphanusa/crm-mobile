// Splash + Đăng nhập + Đăng ký (M2). Logic gọi API ở src/api/auth.ts.
import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Field } from '../components/Field';
import { useAuth } from '../auth/AuthContext';
import {
  MIN_PASSWORD,
  TenantChoice,
  errorMessage,
  isValidEmail,
  isValidSlug,
  login,
  signup,
  slugify,
  suggestedSlugOf,
} from '../api/auth';
import { colors, spacing, typography } from '../theme';

export const APP_NAME = 'CRM Agent Việt';

export function SplashScreen() {
  return (
    <View style={styles.splash} testID="splash">
      <Text style={styles.brand}>{APP_NAME}</Text>
      <View style={styles.accent} />
      <ActivityIndicator color={colors.bronzeLight} size="large" style={{ marginTop: spacing.xl }} />
      <Text style={styles.splashHint}>Đang kiểm tra phiên đăng nhập…</Text>
    </View>
  );
}

function AuthLayout({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.brand}>{APP_NAME}</Text>
        <View style={styles.accent} />
        <Card style={styles.card}>
          <Text style={typography.title}>{title}</Text>
          {children}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const ErrorText = ({ msg }: { msg: string }) => (
  <Text testID="auth-error" accessibilityRole="alert" style={styles.error}>
    {msg}
  </Text>
);

export function LoginScreen({ onSignup, initialEmail = '' }: { onSignup: () => void; initialEmail?: string }) {
  const { signedIn } = useAuth();
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tenants, setTenants] = useState<TenantChoice[] | null>(null);

  async function submit(tenant?: string) {
    if (busy) return;
    if (!isValidEmail(email) || !password) {
      setError('Vui lòng nhập email và mật khẩu.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await login(email, password, tenant);
      if (r.kind === 'ok') {
        signedIn();
        return; // màn này sắp bị gỡ, không setState nữa
      }
      if (r.tenants.length === 1) {
        setBusy(false);
        return submit(r.tenants[0].slug);
      }
      setTenants(r.tenants);
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  if (tenants) {
    return (
      <AuthLayout title="Chọn tài khoản">
        <Text style={typography.body}>Email này có nhiều tài khoản. Chọn tài khoản bạn muốn vào:</Text>
        {tenants.map((t) => (
          <Button
            key={t.slug}
            testID={`tenant-${t.slug}`}
            variant="secondary"
            disabled={busy}
            title={`${t.business_name} (${t.slug})`}
            onPress={() => submit(t.slug)}
          />
        ))}
        {error ? <ErrorText msg={error} /> : null}
        {busy ? <ActivityIndicator color={colors.bronze} /> : null}
        <Button
          testID="tenant-back"
          variant="secondary"
          disabled={busy}
          title="Quay lại"
          onPress={() => {
            setTenants(null);
            setError('');
          }}
        />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Đăng nhập">
      <Field
        testID="login-email"
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        textContentType="username"
        placeholder="email@congty.com"
      />
      <Field
        testID="login-password"
        label="Mật khẩu"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="current-password"
        textContentType="password"
        onSubmitEditing={() => submit()}
      />
      {error ? <ErrorText msg={error} /> : null}
      <Button testID="login-submit" title={busy ? 'Đang đăng nhập…' : 'Đăng nhập'} disabled={busy} onPress={() => submit()} />
      <Button testID="goto-signup" variant="secondary" disabled={busy} title="Chưa có tài khoản? Đăng ký dùng thử" onPress={onSignup} />
    </AuthLayout>
  );
}

export function SignupScreen({ onLogin }: { onLogin: (email?: string) => void }) {
  const { signedIn } = useAuth();
  const [business, setBusiness] = useState('');
  const [owner, setOwner] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [suggested, setSuggested] = useState<string | null>(null);

  function onBusiness(v: string) {
    setBusiness(v);
    if (!slugTouched) setSlug(slugify(v));
  }

  async function submit() {
    if (busy) return;
    setSuggested(null);
    const s = slug.trim().toLowerCase();
    let problem = '';
    if (!business.trim()) problem = 'Vui lòng nhập tên business.';
    else if (!owner.trim()) problem = 'Vui lòng nhập tên của bạn.';
    else if (!isValidEmail(email)) problem = 'Địa chỉ email không hợp lệ.';
    else if (password.length < MIN_PASSWORD) problem = `Mật khẩu phải có ít nhất ${MIN_PASSWORD} ký tự.`;
    else if (!isValidSlug(s)) problem = 'Địa chỉ riêng không hợp lệ. Chỉ dùng chữ thường không dấu, số và dấu gạch ngang.';
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const r = await signup({ business_name: business, owner_name: owner, email, password, slug: s });
      if (r.kind === 'ok') {
        signedIn();
        return;
      }
      // Hiếm: tạo xong nhưng token đòi chọn tenant → về đăng nhập để chọn.
      onLogin(email.trim().toLowerCase());
      return;
    } catch (e) {
      setError(errorMessage(e));
      setSuggested(suggestedSlugOf(e));
    }
    setBusy(false);
  }

  return (
    <AuthLayout title="Đăng ký dùng thử">
      <Text style={typography.caption}>Dùng thử miễn phí 7 ngày, không cần thẻ. Sau đó $9.99/tháng.</Text>
      <Field testID="signup-business" label="Tên business" value={business} onChangeText={onBusiness} autoCapitalize="words" />
      <Field testID="signup-owner" label="Tên của bạn" value={owner} onChangeText={setOwner} autoCapitalize="words" textContentType="name" />
      <Field
        testID="signup-email"
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        textContentType="username"
      />
      <Field
        testID="signup-password"
        label="Mật khẩu"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        hint={`Ít nhất ${MIN_PASSWORD} ký tự`}
      />
      <Field
        testID="signup-slug"
        label="Địa chỉ riêng (slug)"
        value={slug}
        onChangeText={(v) => {
          setSlugTouched(true);
          setSlug(v);
        }}
        autoCapitalize="none"
        hint="Tự gợi ý từ tên business, bạn có thể sửa."
      />
      {error ? <ErrorText msg={error} /> : null}
      {suggested ? (
        <Button
          testID="use-suggested-slug"
          variant="secondary"
          title={`Dùng "${suggested}"`}
          onPress={() => {
            setSlugTouched(true);
            setSlug(suggested);
            setSuggested(null);
            setError('');
          }}
        />
      ) : null}
      <Button testID="signup-submit" title={busy ? 'Đang tạo tài khoản…' : 'Tạo tài khoản'} disabled={busy} onPress={submit} />
      <Button testID="goto-login" variant="secondary" disabled={busy} title="Đã có tài khoản? Đăng nhập" onPress={() => onLogin()} />
    </AuthLayout>
  );
}

/** Luồng khách: đăng nhập ⇄ đăng ký. */
export function GuestFlow() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [prefill, setPrefill] = useState('');
  return mode === 'login' ? (
    <LoginScreen key="login" initialEmail={prefill} onSignup={() => setMode('signup')} />
  ) : (
    <SignupScreen
      key="signup"
      onLogin={(email) => {
        setPrefill(email ?? '');
        setMode('login');
      }}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.navy },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  splash: { flex: 1, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  splashHint: { color: colors.textOnNavy, opacity: 0.7, marginTop: spacing.md, fontSize: 13 },
  brand: { color: colors.textOnNavy, fontSize: 26, fontWeight: '700', textAlign: 'center' },
  accent: { alignSelf: 'center', width: 48, height: 3, borderRadius: 2, backgroundColor: colors.bronzeLight, marginBottom: spacing.lg },
  card: { gap: spacing.md },
  error: { color: colors.danger, fontSize: 14 },
});
