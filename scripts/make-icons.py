#!/usr/bin/env python3
"""PWA用のPNGアイコンを生成する（CIで実行。要 Pillow）。public/icons/icon.svg と同じデザイン。"""
import os
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'icons')
os.makedirs(OUT, exist_ok=True)
FONTS = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf']


def make(size, maskable, name):
    img = Image.new('RGB', (size, size), (15, 17, 21))
    d = ImageDraw.Draw(img)
    pad = int(size * (0.22 if maskable else 0.12))
    acc = (255, 196, 61)
    inner = size - 2 * pad
    cx = size / 2
    r = inner * 0.22
    cy = pad + inner * 0.36
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=acc)
    w1, w2 = r * 0.55, r * 1.05
    top, bot = cy + r * 0.4, pad + inner * 0.86
    d.polygon([(cx - w1, top), (cx + w1, top), (cx + w2, bot), (cx - w2, bot)], fill=acc)
    for f in FONTS:
        if os.path.exists(f):
            d.text((cx, cy + r * 0.05), '?', font=ImageFont.truetype(f, int(r * 1.5)), fill=(15, 17, 21), anchor='mm')
            break
    img.save(os.path.join(OUT, name))


make(192, False, 'icon-192.png')
make(512, False, 'icon-512.png')
make(512, True, 'icon-maskable-512.png')
print('icons generated')
