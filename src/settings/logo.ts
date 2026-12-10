// M9: chuẩn bị logo để tải lên — kiểm tra định dạng (magic bytes qua base64) + dung lượng TRƯỚC khi gửi,
// báo tiếng Việt khớp thông điệp server. Không log nội dung ảnh.
import { LOGO_MAX_BYTES } from '../api/settings';

export const LOGO_ERR_TYPE = 'Ảnh không hợp lệ. Chỉ nhận PNG, JPG, GIF hoặc WebP (tối đa 2 MB).';
export const LOGO_ERR_SIZE = 'Ảnh quá lớn (tối đa 2 MB).';

/** MIME theo magic bytes đầu file (từ base64). Không tin mime picker trả (HEIC/không rõ). */
export function mimeFromBase64(b64: string): string | null {
  if (b64.startsWith('iVBORw0KGgo')) return 'image/png';
  if (b64.startsWith('/9j/')) return 'image/jpeg';
  if (b64.startsWith('R0lGODdh') || b64.startsWith('R0lGODlh')) return 'image/gif';
  if (b64.startsWith('UklGR')) {
    try {
      const head = atob(b64.slice(0, 16)); // 12 byte đầu: "RIFF" + size + "WEBP"
      if (head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP') return 'image/webp';
    } catch {
      // base64 hỏng → không nhận
    }
  }
  return null;
}

export const byteLengthOfBase64 = (b64: string): number => {
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
};

export type PickedAsset = { base64?: string | null; fileSize?: number | null };
export type LogoPrep = { ok: true; dataUrl: string } | { ok: false; error: string };

export function prepareLogo(asset: PickedAsset | null | undefined): LogoPrep {
  const b64 = asset?.base64;
  if (!b64 || typeof b64 !== 'string') return { ok: false, error: LOGO_ERR_TYPE };
  const size = Math.max(asset?.fileSize ?? 0, byteLengthOfBase64(b64));
  if (size > LOGO_MAX_BYTES) return { ok: false, error: LOGO_ERR_SIZE };
  const mime = mimeFromBase64(b64);
  if (!mime) return { ok: false, error: LOGO_ERR_TYPE };
  return { ok: true, dataUrl: `data:${mime};base64,${b64}` };
}
