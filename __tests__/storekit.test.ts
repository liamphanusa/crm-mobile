// Wrapper StoreKit: react-native-iap bị mock (không chạm native module).
const mockIap = {
  initConnection: jest.fn(),
  fetchProducts: jest.fn(),
  requestPurchase: jest.fn(),
  getAvailablePurchases: jest.fn(),
  finishTransaction: jest.fn(),
  purchaseUpdatedListener: jest.fn(),
  purchaseErrorListener: jest.fn(),
};
jest.mock('react-native-iap', () => mockIap);

import type * as SK from '../src/billing/storekit';

let PRODUCT_ID: string; let StoreFailure: typeof SK.StoreFailure; let getStoreKit: typeof SK.getStoreKit;

const JWS = 'eyJ.PAY.SIG';
beforeEach(() => {
  jest.resetModules(); // connection (module-level) khởi tạo lại mỗi test
  const sk = require('../src/billing/storekit') as typeof SK;
  ({ PRODUCT_ID, StoreFailure, getStoreKit } = sk);
  Object.values(mockIap).forEach((f) => f.mockReset());
  mockIap.initConnection.mockResolvedValue(true);
});

describe('storekit wrapper (react-native-iap 17.4.1 mock)', () => {
  it('chỉ nạp module khi dùng (require lười) + available() theo Platform iOS', () => {
    expect(getStoreKit().available()).toBe(true);
    expect(mockIap.initConnection).not.toHaveBeenCalled();
  });
  it('loadProducts: initConnection 1 lần, fetchProducts đúng sku + type subs, lọc sku khác', async () => {
    mockIap.fetchProducts.mockResolvedValue([{ id: PRODUCT_ID, displayPrice: '$9.99' }, { id: 'other', displayPrice: '$1' }]);
    const r = await getStoreKit().loadProducts();
    await getStoreKit().loadProducts();
    expect(r).toEqual([{ sku: PRODUCT_ID, displayPrice: '$9.99' }]);
    expect(mockIap.fetchProducts).toHaveBeenCalledWith({ skus: ['com.crmagent.app.membership'], type: 'subs' });
    expect(mockIap.initConnection).toHaveBeenCalledTimes(1);
  });
  it('requestPurchase: gói tháng, type subs', async () => {
    mockIap.requestPurchase.mockResolvedValue(undefined);
    await getStoreKit().requestPurchase(PRODUCT_ID);
    expect(mockIap.requestPurchase).toHaveBeenCalledWith({ request: { apple: { sku: PRODUCT_ID } }, type: 'subs' });
  });
  it('requestPurchase: mã lỗi → StoreFailure đúng loại', async () => {
    for (const [code, want] of [['user-cancelled', 'cancelled'], ['pending', 'pending'], ['deferred-payment', 'pending'], ['network-error', 'network'], ['service-error', 'network'], ['xyz', 'failed']]) {
      mockIap.requestPurchase.mockRejectedValueOnce({ code });
      await expect(getStoreKit().requestPurchase(PRODUCT_ID)).rejects.toMatchObject({ code: want });
    }
  });
  it('initConnection lỗi / false → unavailable, thử kết nối lại lần sau', async () => {
    mockIap.initConnection.mockResolvedValueOnce(false);
    await expect(getStoreKit().loadProducts()).rejects.toBeInstanceOf(StoreFailure);
    mockIap.initConnection.mockRejectedValueOnce(new Error('x'));
    await expect(getStoreKit().loadProducts()).rejects.toMatchObject({ code: 'unavailable' });
    mockIap.fetchProducts.mockResolvedValue([{ id: PRODUCT_ID, displayPrice: '$9.99' }]);
    await expect(getStoreKit().loadProducts()).resolves.toHaveLength(1);
  });
  it('getAvailablePurchases: lấy JWS = purchaseToken, bỏ sản phẩm khác và giao dịch thiếu token', async () => {
    mockIap.getAvailablePurchases.mockResolvedValue([
      { id: 'a', transactionId: '111', productId: PRODUCT_ID, purchaseToken: JWS },
      { id: 'b', transactionId: '222', productId: 'other', purchaseToken: JWS },
      { id: 'c', transactionId: '333', productId: PRODUCT_ID, purchaseToken: null },
    ]);
    expect(await getStoreKit().getAvailablePurchases()).toEqual([{ sku: PRODUCT_ID, transactionId: '111', signedTransaction: JWS }]);
  });
  it('listen: purchaseUpdated → onTransaction; thiếu token → onError; hủy → cancelled; remove khi hủy đăng ký', () => {
    const rm = jest.fn();
    let upd: (p: unknown) => void = () => {}; let err: (e: unknown) => void = () => {};
    mockIap.purchaseUpdatedListener.mockImplementation((f) => { upd = f; return { remove: rm }; });
    mockIap.purchaseErrorListener.mockImplementation((f) => { err = f; return { remove: rm }; });
    const onTransaction = jest.fn(); const onError = jest.fn();
    const off = getStoreKit().listen({ onTransaction, onError });
    upd({ id: 'x', transactionId: '9', productId: PRODUCT_ID, purchaseToken: JWS });
    expect(onTransaction).toHaveBeenCalledWith({ sku: PRODUCT_ID, transactionId: '9', signedTransaction: JWS });
    upd({ id: 'x', transactionId: '9', productId: PRODUCT_ID });
    expect(onError.mock.calls[0][0].code).toBe('failed');
    err({ code: 'user-cancelled' });
    expect(onError.mock.calls[1][0].code).toBe('cancelled');
    off();
    expect(rm).toHaveBeenCalledTimes(2);
  });
  it('listen: không có native module → onError(unavailable), không throw', () => {
    mockIap.purchaseUpdatedListener.mockImplementation(() => { throw new Error('no native'); });
    const onError = jest.fn();
    expect(() => getStoreKit().listen({ onTransaction: jest.fn(), onError })()).not.toThrow();
    expect(onError.mock.calls[0][0].code).toBe('unavailable');
  });
  it('finish: gói tự gia hạn (isConsumable false), lỗi nuốt không throw', async () => {
    mockIap.finishTransaction.mockResolvedValue(undefined);
    await getStoreKit().finish({ sku: PRODUCT_ID, transactionId: '5', signedTransaction: JWS });
    expect(mockIap.finishTransaction).toHaveBeenCalledWith({ purchase: { id: '5', productId: PRODUCT_ID }, isConsumable: false });
    mockIap.finishTransaction.mockRejectedValueOnce(new Error('x'));
    await expect(getStoreKit().finish({ sku: PRODUCT_ID, transactionId: '6', signedTransaction: JWS })).resolves.toBeUndefined();
  });
});
