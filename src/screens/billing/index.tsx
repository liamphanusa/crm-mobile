// Màn hình Thanh toán (M7): trạng thái gói, mua $9.99/tháng qua Apple IAP, khôi phục, Customer Portal.
// Apple cấm dẫn ra web để trả tiền → KHÔNG có link/nút checkout web; Portal chỉ để quản lý/hủy gói.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { errorMessage } from '../../api/auth';
import { AuthExpired } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { setBillingBlocked } from '../../auth/billingGate';
import { BillingStatus, createPortalUrl, getBillingStatus, verifyAppleTransaction } from '../../api/billing';
import { PRODUCT_ID, StoreFailure, StoreTransaction, getStoreKit } from '../../billing/storekit';
import { colors, spacing, typography } from '../../theme';

type Busy = null | 'buy' | 'verify' | 'restore' | 'portal';
type Notice = { kind: 'ok' | 'error' | 'info'; text: string };

const dayWord = (n: number) => `${n} ngày`;

/** Dòng trạng thái + chi tiết theo billing_state của server. Xuất ra để test. */
export function describeBilling(b: BillingStatus['billing']): { title: string; detail: string | null } {
  switch (b.status) {
    case 'active':
      return { title: 'Đang hoạt động', detail: 'Gói $9.99/tháng đang hoạt động.' };
    case 'trial': {
      if (b.blocked) return { title: 'Dùng thử đã hết hạn', detail: 'Nâng cấp để tiếp tục sử dụng.' };
      const d = b.trial_days_left;
      if (d == null) return { title: 'Đang dùng thử', detail: null };
      return { title: `Dùng thử — còn ${dayWord(Math.max(d, 0))}`, detail: d <= 0 ? 'Hôm nay là ngày dùng thử cuối cùng.' : null };
    }
    case 'past_due': {
      if (b.blocked) return { title: 'Quá hạn thanh toán', detail: 'Đã hết thời gian ân hạn. Nâng cấp để tiếp tục sử dụng.' };
      const d = b.grace_days_left;
      return { title: 'Quá hạn thanh toán', detail: d == null ? 'Đang trong thời gian ân hạn.' : `Còn ${dayWord(Math.max(d, 0))} ân hạn trước khi bị khóa.` };
    }
    case 'cancelled':
      return { title: 'Đã hủy', detail: 'Gói đã bị hủy. Nâng cấp để dùng lại.' };
    case 'suspended':
      return { title: 'Tạm khóa', detail: 'Tài khoản đã bị tạm khóa. Vui lòng liên hệ quản trị viên.' };
    default:
      return { title: 'Không rõ trạng thái', detail: null };
  }
}

function storeMessage(e: unknown): Notice {
  const code = e instanceof StoreFailure ? e.code : 'failed';
  switch (code) {
    case 'cancelled':
      return { kind: 'info', text: 'Bạn đã hủy giao dịch. Chưa bị tính phí.' };
    case 'pending':
      return { kind: 'info', text: 'Giao dịch đang chờ phê duyệt. Gói sẽ được kích hoạt sau khi Apple xác nhận.' };
    case 'network':
      return { kind: 'error', text: 'Không kết nối được App Store. Kiểm tra mạng rồi thử lại.' };
    case 'unavailable':
      return { kind: 'error', text: 'Không dùng được App Store trên thiết bị này.' };
    default:
      return { kind: 'error', text: 'Giao dịch Apple không thành công. Vui lòng thử lại.' };
  }
}

export function BillingScreen() {
  const store = getStoreKit();
  const { signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const alive = useRef(true);
  const verifying = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const s = await getBillingStatus();
      if (!alive.current) return;
      setStatus(s);
      setLoadError(null);
    } catch (e) {
      if (!alive.current) return;
      setLoadError(errorMessage(e));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Đồng bộ cờ khóa với server: mua xong (blocked=false) → mở lại app; còn khóa → giữ ở màn này.
  useEffect(() => { if (status) setBillingBlocked(!!status.billing.blocked); }, [status]);

  /** Gửi JWS lên server; xác nhận xong mới finish + đọc lại trạng thái. Lỗi → không finish (StoreKit giao lại / restore được). */
  const verifyTx = useCallback(async (tx: StoreTransaction): Promise<boolean> => {
    try {
      const r = await verifyAppleTransaction(tx.signedTransaction);
      if (!r?.ok) throw new Error('verify');
      await store.finish(tx);
      if (!alive.current) return true;
      try {
        const s = await getBillingStatus();
        if (alive.current) setStatus(s);
      } catch {
        if (alive.current && r.billing) setStatus((prev) => (prev ? { ...prev, billing: r.billing } : prev));
      }
      return true;
    } catch (e) {
      if (e instanceof AuthExpired) return false; // đã về đăng nhập
      if (alive.current) setNotice({ kind: 'error', text: errorMessage(e) });
      return false;
    }
  }, [store]);

  const onTransaction = useCallback(async (tx: StoreTransaction) => {
    if (verifying.current) return;
    verifying.current = true;
    if (alive.current) { setBusy('verify'); setNotice(null); }
    const ok = await verifyTx(tx);
    verifying.current = false;
    if (!alive.current) return;
    setBusy(null);
    if (ok) setNotice({ kind: 'ok', text: 'Đã kích hoạt gói. Cảm ơn bạn!' });
  }, [verifyTx]);

  useEffect(() => {
    return store.listen({
      onTransaction: (tx) => { void onTransaction(tx); },
      onError: (e) => { if (alive.current) { setNotice(storeMessage(e)); setBusy((b) => (b === 'verify' ? b : null)); } },
    });
  }, [store, onTransaction]);

  const buy = async () => {
    setBusy('buy');
    setNotice(null);
    try {
      const products = await store.loadProducts();
      if (!products.some((p) => p.sku === PRODUCT_ID)) {
        if (alive.current) setNotice({ kind: 'error', text: 'Gói chưa sẵn sàng trên App Store. Vui lòng thử lại sau.' });
        return;
      }
      await store.requestPurchase(PRODUCT_ID);
    } catch (e) {
      if (alive.current) setNotice(storeMessage(e));
    } finally {
      if (alive.current) setBusy((b) => (b === 'verify' ? b : null));
    }
  };

  const restore = async () => {
    setBusy('restore');
    setNotice(null);
    try {
      const txs = await store.getAvailablePurchases();
      if (txs.length === 0) {
        if (alive.current) setNotice({ kind: 'info', text: 'Không tìm thấy gói đã mua để khôi phục.' });
        return;
      }
      let ok = false;
      for (const tx of txs) {
        if (await verifyTx(tx)) { ok = true; break; }
      }
      if (alive.current && ok) setNotice({ kind: 'ok', text: 'Đã khôi phục gói.' });
    } catch (e) {
      if (alive.current) setNotice(storeMessage(e));
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const portal = async () => {
    setBusy('portal');
    setNotice(null);
    try {
      const url = await createPortalUrl();
      if (!/^https:\/\//i.test(url)) throw new Error('bad url');
      await WebBrowser.openBrowserAsync(url);
    } catch (e) {
      if (!(e instanceof AuthExpired) && alive.current) setNotice({ kind: 'error', text: e instanceof Error && e.message === 'bad url' ? 'Không mở được trang quản lý thanh toán.' : errorMessage(e) });
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  // M7 fix 2 (D1): khi bị khóa, màn này là màn duy nhất (không tab bar, không nút Quay lại) → luôn có Đăng xuất
  // (hiện ở mọi trạng thái cho nhất quán, kể cả lúc đang tải / lỗi tải).
  const logoutButton = (
    <Button testID="logout" variant="secondary" disabled={signingOut} title={signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
      onPress={async () => { setSigningOut(true); await signOut(); }} />
  );

  if (loading && !status) return <View style={styles.wrap}><ActivityIndicator testID="billing-loading" color={colors.bronze} style={styles.loader} /><View style={styles.retry}>{logoutButton}</View></View>;
  if (!status) {
    return (
      <View style={styles.wrap}>
        <EmptyState title="Không tải được thông tin gói" hint={loadError ?? 'Đã có lỗi xảy ra.'} />
        <View style={styles.retry}><Button testID="billing-retry" title="Thử lại" onPress={() => void load()} /></View>
        <View style={styles.retry}>{logoutButton}</View>
      </View>
    );
  }

  const b = status.billing;
  const info = describeBilling(b);
  const canBuy = b.status !== 'active' && b.status !== 'suspended';
  const storeOk = store.available();
  const disabled = busy !== null;
  const noticeColor = notice?.kind === 'error' ? colors.danger : notice?.kind === 'ok' ? colors.success : colors.textMuted;

  return (
    <ScrollView testID="billing-scroll" style={styles.wrap} contentContainerStyle={styles.content}>
      <Card>
        <Text style={typography.caption}>Gói của bạn</Text>
        <Text testID="billing-status" style={[typography.heading, styles.status]}>{info.title}</Text>
        {info.detail ? <Text testID="billing-detail" style={typography.body}>{info.detail}</Text> : null}
        <Text testID="billing-price" style={[typography.caption, styles.price]}>$9.99/tháng, tự gia hạn</Text>
      </Card>

      {notice ? <Text testID="billing-notice" style={[typography.body, { color: noticeColor }]}>{notice.text}</Text> : null}
      {busy === 'verify' ? <Text testID="billing-verifying" style={typography.caption}>Đang xác nhận với Apple…</Text> : null}

      <Card style={styles.actions}>
        {canBuy ? (
          <Button testID="billing-upgrade" title={busy === 'buy' ? 'Đang mở App Store…' : 'Nâng cấp — $9.99/tháng'} disabled={disabled || !storeOk} onPress={() => void buy()} />
        ) : null}
        <Button testID="billing-restore" variant="secondary" title={busy === 'restore' ? 'Đang khôi phục…' : 'Khôi phục gói đã mua'} disabled={disabled || !storeOk} onPress={() => void restore()} />
        {!storeOk ? <Text testID="billing-store-unavailable" style={typography.caption}>Mua gói chỉ dùng được trên iPhone (bản cài từ App Store / TestFlight).</Text> : null}
        {status.has_customer ? (
          <Button testID="billing-portal" variant="secondary" title={busy === 'portal' ? 'Đang mở…' : 'Quản lý thanh toán'} disabled={disabled} onPress={() => void portal()} />
        ) : b.status === 'active' ? (
          <Text testID="billing-apple-manage" style={typography.caption}>Gói mua qua Apple được quản lý trong Cài đặt iPhone → Apple ID → Đăng ký.</Text>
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
  retry: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xl },
  status: { marginVertical: spacing.sm },
  price: { marginTop: spacing.sm },
  actions: { gap: spacing.md },
});
