// StoreKit 2 qua react-native-iap 17.4.1 cho gói tháng $9.99. Nạp LƯỜI bằng require:
// jest / Expo Go / web không chạm native module. Test tiêm bản giả bằng setStoreKit().
// JWS Apple (purchaseToken trên iOS) là bí mật: không log, không lưu đĩa.
import { Platform } from 'react-native';

/** Hằng số, KHÔNG đổi (App Store Connect). */
export const PRODUCT_ID = 'com.crmagent.app.membership';

export type StoreTransaction = { sku: string; transactionId: string; signedTransaction: string };
export type StoreFailureCode = 'cancelled' | 'pending' | 'network' | 'unavailable' | 'failed';
export class StoreFailure extends Error {
  constructor(public code: StoreFailureCode) {
    super(code);
  }
}

export interface StoreKitApi {
  /** false khi không dùng được StoreKit (web, Expo Go, Android…). */
  available(): boolean;
  /** Có thể rỗng nếu sản phẩm chưa tạo trên App Store Connect. */
  loadProducts(): Promise<{ sku: string; displayPrice: string }[]>;
  /** Mở bảng mua; kết quả thật đến qua listen(). Chỉ reject khi không mở được / người dùng hủy. */
  requestPurchase(sku: string): Promise<void>;
  /** Giao dịch đã mua (restore). */
  getAvailablePurchases(): Promise<StoreTransaction[]>;
  listen(h: { onTransaction: (t: StoreTransaction) => void; onError: (e: StoreFailure) => void }): () => void;
  /** Báo StoreKit đã giao hàng (chỉ sau khi server xác nhận). Không bao giờ throw. */
  finish(t: StoreTransaction): Promise<void>;
}

type Iap = typeof import('react-native-iap');
const iap = (): Iap => require('react-native-iap') as Iap;

let connection: Promise<boolean> | null = null;
async function connect(): Promise<void> {
  if (!connection) {
    connection = iap().initConnection().catch((e: unknown) => {
      connection = null;
      throw e;
    });
  }
  let ok = false;
  try {
    ok = await connection;
  } catch {
    throw new StoreFailure('unavailable');
  }
  if (!ok) {
    connection = null;
    throw new StoreFailure('unavailable');
  }
}

function failure(e: unknown): StoreFailure {
  if (e instanceof StoreFailure) return e;
  const code = (e as { code?: string } | null)?.code;
  if (code === 'user-cancelled') return new StoreFailure('cancelled');
  if (code === 'pending' || code === 'deferred-payment') return new StoreFailure('pending');
  if (code === 'network-error' || code === 'service-error') return new StoreFailure('network');
  return new StoreFailure('failed');
}

function toTx(p: { id?: string; productId?: string; purchaseToken?: string | null; transactionId?: string }): StoreTransaction | null {
  const jws = p.purchaseToken;
  const id = p.transactionId || p.id;
  if (!jws || !id || p.productId !== PRODUCT_ID) return null;
  return { sku: p.productId, transactionId: id, signedTransaction: jws };
}

const nativeStoreKit: StoreKitApi = {
  available: () => Platform.OS === 'ios',

  async loadProducts() {
    try {
      await connect();
      const items = (await iap().fetchProducts({ skus: [PRODUCT_ID], type: 'subs' })) ?? [];
      return items.filter((p) => p.id === PRODUCT_ID).map((p) => ({ sku: p.id, displayPrice: p.displayPrice }));
    } catch (e) {
      throw failure(e);
    }
  },

  async requestPurchase(sku) {
    try {
      await connect();
      await iap().requestPurchase({ request: { apple: { sku } }, type: 'subs' });
    } catch (e) {
      throw failure(e);
    }
  },

  async getAvailablePurchases() {
    try {
      await connect();
      const list = (await iap().getAvailablePurchases()) ?? [];
      return list.map((p) => toTx(p as never)).filter((t): t is StoreTransaction => t !== null);
    } catch (e) {
      throw failure(e);
    }
  },

  listen({ onTransaction, onError }) {
    try {
      const m = iap();
      const a = m.purchaseUpdatedListener((p) => {
        const tx = toTx(p as never);
        if (tx) onTransaction(tx);
        else onError(new StoreFailure('failed'));
      });
      const b = m.purchaseErrorListener((e) => onError(failure(e)));
      return () => {
        a.remove();
        b.remove();
      };
    } catch {
      onError(new StoreFailure('unavailable')); // không có native module (Expo Go, jest…) — không crash
      return () => {};
    }
  },

  async finish(t) {
    try {
      await iap().finishTransaction({ purchase: { id: t.transactionId, productId: t.sku } as never, isConsumable: false });
    } catch {
      /* chưa finish → StoreKit giao lại lần mở app sau và server chống trùng — không bao giờ gây lỗi */
    }
  },
};

let current: StoreKitApi = nativeStoreKit;
export const getStoreKit = (): StoreKitApi => current;
/** Chỉ cho test: tiêm StoreKit giả; gọi không tham số để khôi phục bản thật. */
export const setStoreKit = (api?: StoreKitApi): void => {
  current = api ?? nativeStoreKit;
};
