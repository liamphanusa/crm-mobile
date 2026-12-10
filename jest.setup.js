// Mock module native không có trong môi trường Jest.
jest.mock('expo-secure-store', () => {
  const store = new Map();
  return {
    setItemAsync: jest.fn(async (k, v) => void store.set(k, v)),
    getItemAsync: jest.fn(async (k) => (store.has(k) ? store.get(k) : null)),
    deleteItemAsync: jest.fn(async (k) => void store.delete(k)),
    __store: store,
  };
});

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

// M8: expo-notifications không chạy được trong Jest — mock mặc định (test push ghi đè từng hàm).
jest.mock('expo-notifications', () => {
  const sub = () => ({ remove: jest.fn() });
  return {
    setNotificationHandler: jest.fn(),
    getPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: false })),
    requestPermissionsAsync: jest.fn(async () => ({ granted: false, canAskAgain: false })),
    getExpoPushTokenAsync: jest.fn(async () => ({ data: 'ExponentPushToken[abcdefghijklmnop]' })),
    addPushTokenListener: jest.fn(sub),
    addNotificationResponseReceivedListener: jest.fn(sub),
    getLastNotificationResponseAsync: jest.fn(async () => null),
    clearLastNotificationResponseAsync: jest.fn(async () => {}),
  };
});

// M9: expo-image-picker không chạy trong Jest — mock mặc định (test settings ghi đè).
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: null })),
}));
