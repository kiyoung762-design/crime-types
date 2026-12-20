#!/usr/bin/env python3
"""범죄의 유형 — PWA 아이콘 생성 (다크 네이비 + 앰버 천칭 엠블럼)."""
import os
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'icons')
os.makedirs(OUT, exist_ok=True)

SS = 4  # supersampling


def lerp(a, b, t):
    return int(round(a + (b - a) * t))


def draw_icon(size, maskable=False):
    S = size * SS
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    r = int(S * (0.22 if not maskable else 0.24))
    # vertical gradient background
    top = (18, 27, 54)
    bot = (8, 12, 24)
    for y in range(S):
        t = y / max(1, S - 1)
        c = (lerp(top[0], bot[0], t), lerp(top[1], bot[1], t), lerp(top[2], bot[2], t), 255)
        d.line([(0, y), (S, y)], fill=c)
    # rounded mask
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=r, fill=255)
    img.putalpha(mask)

    # content scale: maskable keeps safe zone
    pad = S * (0.15 if not maskable else 0.20)
    cx = S / 2
    amber = (245, 185, 66, 255)
    amber2 = (255, 209, 102, 255)
    crimson = (229, 72, 77, 255)
    cream = (244, 236, 216, 255)
    line_w = max(2, int(S * 0.018))

    # outer ring
    ring_inset = S * (0.055 if not maskable else 0.085)
    d.rounded_rectangle([ring_inset, ring_inset, S - ring_inset, S - ring_inset],
                        radius=int(r * 0.78), outline=(245, 185, 66, 110), width=max(2, int(S * 0.008)))

    # scales geometry (within content box)
    x0, x1 = pad, S - pad
    y0, y1 = pad, S - pad
    w = x1 - x0
    h = y1 - y0
    stand_x = cx
    beam_y = y0 + h * 0.30
    base_y = y0 + h * 0.84
    beam_l = x0 + w * 0.10
    beam_r = x1 - w * 0.10
    pan_r = w * 0.155

    # stand/base
    d.line([(stand_x, beam_y), (stand_x, base_y)], fill=amber, width=line_w)
    d.polygon([(stand_x - w * 0.17, base_y), (stand_x + w * 0.17, base_y),
               (stand_x + w * 0.11, base_y + h * 0.055), (stand_x - w * 0.11, base_y + h * 0.055)],
              fill=amber)
    # finial
    fr = w * 0.042
    d.ellipse([stand_x - fr, beam_y - fr - h * 0.03, stand_x + fr, beam_y + fr - h * 0.03], fill=amber2)
    # beam
    d.line([(beam_l, beam_y), (beam_r, beam_y)], fill=amber, width=line_w)
    d.ellipse([beam_l - fr * 0.7, beam_y - fr * 0.7, beam_l + fr * 0.7, beam_y + fr * 0.7], fill=amber)
    d.ellipse([beam_r - fr * 0.7, beam_y - fr * 0.7, beam_r + fr * 0.7, beam_y + fr * 0.7], fill=amber)

    # pans
    pan_y = beam_y + h * 0.32
    for px in (beam_l, beam_r):
        d.line([(px, beam_y), (px - pan_r * 0.72, pan_y)], fill=amber, width=max(2, line_w // 2))
        d.line([(px, beam_y), (px + pan_r * 0.72, pan_y)], fill=amber, width=max(2, line_w // 2))
        d.pieslice([px - pan_r, pan_y - pan_r, px + pan_r, pan_y + pan_r], 0, 180, fill=(amber[0], amber[1], amber[2], 235))
        d.line([(px - pan_r, pan_y), (px + pan_r, pan_y)], fill=amber2, width=max(2, line_w // 2))

    # crimson base accent line
    d.line([(stand_x - w * 0.10, base_y + h * 0.075), (stand_x + w * 0.10, base_y + h * 0.075)],
           fill=crimson, width=max(2, line_w))

    img = img.resize((size, size), Image.LANCZOS)
    return img


def save(img, name):
    p = os.path.join(OUT, name)
    img.save(p, 'PNG')
    print('saved', os.path.relpath(p, ROOT), img.size)


def main():
    save(draw_icon(512), 'icon-512.png')
    save(draw_icon(192), 'icon-192.png')
    save(draw_icon(512, maskable=True), 'icon-512-maskable.png')
    save(draw_icon(192, maskable=True), 'icon-192-maskable.png')
    save(draw_icon(180), 'apple-touch-icon.png')
    save(draw_icon(32), 'favicon-32.png')
    save(draw_icon(16), 'icon-16.png')
    save(draw_icon(32), 'favicon.png')


if __name__ == '__main__':
    main()
