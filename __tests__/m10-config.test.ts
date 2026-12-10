// M10 — cấu hình phát hành: app.json đủ field, icon/splash là PNG thật đúng kích thước, không projectId giả.
import fs from 'fs';
import path from 'path';

const root = path.join(__dirname, '..');
const expo = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;

function pngSize(file: string) {
  const b = fs.readFileSync(path.join(root, file));
  expect(b.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length, colorType: b[25] };
}

describe('M10 app.json + tài sản', () => {
  it('field định danh đúng', () => {
    expect(expo.name).toBe('CRM Agent Việt');
    expect(expo.slug).toBe('crm-agent');
    expect(expo.scheme).toBe('crmagent');
    expect(expo.orientation).toBe('portrait');
    expect(expo.ios.bundleIdentifier).toBe('com.crmagent.app');
    expect(expo.ios.infoPlist.ITSAppUsesNonExemptEncryption).toBe(false);
  });
  it('supportsTablet giữ false (quyết định chờ Liam)', () => {
    expect(expo.ios.supportsTablet).toBe(false);
  });
  it('icon 1024×1024 PNG thật, không kênh alpha, không rỗng', () => {
    expect(expo.icon).toBe('./assets/icon.png');
    const s = pngSize('assets/icon.png');
    expect([s.w, s.h]).toEqual([1024, 1024]);
    expect(s.bytes).toBeGreaterThan(10_000);
    expect([0, 2]).toContain(s.colorType); // 6 = RGBA (Apple từ chối icon có alpha)
  });
  it('splash PNG thật, nền khớp backgroundColor', () => {
    expect(expo.splash).toEqual({ image: './assets/splash.png', resizeMode: 'contain', backgroundColor: '#1d2431' });
    expect(expo.backgroundColor).toBe('#1d2431');
    const s = pngSize('assets/splash.png');
    expect(s.w).toBeGreaterThanOrEqual(1242);
    expect(s.h).toBeGreaterThan(s.w);
    expect(s.bytes).toBeGreaterThan(10_000);
  });
  it('KHÔNG có extra.eas.projectId giả (chỉ có sau khi Liam chạy eas init)', () => {
    expect(expo.extra?.eas?.projectId).toBeUndefined();
  });
});
