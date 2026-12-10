"""Sinh assets/icon.png (1024x1024) và assets/splash.png (1284x2778) cho CRM Agent Việt.
Chạy: python3 tools/make_assets.py  — màu theo SAAS-PLAN §2.7: navy #1d2431, bronze-gold #9a7b2d."""
import os
from PIL import Image, ImageDraw, ImageFont

NAVY = (0x1d, 0x24, 0x31); GOLD = (0x9a, 0x7b, 0x2d); GOLD_LT = (0xc4, 0xa2, 0x4a); WHITE = (255, 255, 255)
FONT_B = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
SS = 2  # siêu lấy mẫu cho nét mịn


def mark(size, cx, cy, r):
    """Ký hiệu: vòng bronze-gold đôi + chữ CRM đậm trắng + vạch vàng dưới chữ. Trả layer RGBA kích thước `size`."""
    w, h = size
    L = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(L)
    cx, cy, r = cx * SS, cy * SS, r * SS
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=GOLD, width=int(r * 0.075))
    r2 = r * 0.86
    d.ellipse([cx - r2, cy - r2, cx + r2, cy + r2], outline=GOLD_LT, width=int(r * 0.022))
    f = ImageFont.truetype(FONT_B, int(r * 0.54))
    bb = d.textbbox((0, 0), 'CRM', font=f)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    d.text((cx - tw / 2 - bb[0], cy - th / 2 - bb[1] - r * 0.05), 'CRM', font=f, fill=WHITE)
    by = cy + th / 2 + r * 0.16
    d.rounded_rectangle([cx - r * 0.34, by, cx + r * 0.34, by + r * 0.075], radius=r * 0.037, fill=GOLD_LT)
    return L.resize((w, h), Image.LANCZOS)


def icon():
    N = 1024
    bg = Image.new('RGB', (N, N), NAVY)
    # nền có chiều sâu nhẹ: vignette tối ở rìa
    v = Image.radial_gradient('L').resize((N, N))  # 0 tâm → 255 rìa
    dark = Image.new('RGB', (N, N), (0x12, 0x17, 0x20))
    bg = Image.composite(dark, bg, v.point(lambda p: int(p * 0.55)))
    bg.paste(mark((N, N), N / 2, N / 2, 390), (0, 0), mark((N, N), N / 2, N / 2, 390))
    bg.save(os.path.join(OUT, 'icon.png'), optimize=True)  # RGB, không alpha (Apple yêu cầu)


def splash():
    W, H = 1284, 2778
    bg = Image.new('RGB', (W, H), NAVY)
    m = mark((W, H), W / 2, H / 2 - 120, 300)
    bg.paste(m, (0, 0), m)
    d = ImageDraw.Draw(bg)
    f = ImageFont.truetype(FONT_B, 96)
    t = 'CRM Agent Việt'
    bb = d.textbbox((0, 0), t, font=f)
    d.text((W / 2 - (bb[2] - bb[0]) / 2 - bb[0], H / 2 + 300), t, font=f, fill=WHITE)
    d.rounded_rectangle([W / 2 - 90, H / 2 + 450, W / 2 + 90, H / 2 + 462], radius=6, fill=GOLD)
    bg.save(os.path.join(OUT, 'splash.png'), optimize=True)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    icon(); splash()
