#!/usr/bin/env python3
"""Sinh icon PNG cho Khung Vàng (chỉ dùng thư viện chuẩn): khung ngắm vàng + xoắn ốc vàng.
Chạy: python3 tools/make-icons.py  → icons/icon-192.png, icon-512.png, maskable-512.png, apple-touch-icon.png"""
import math, os, struct, zlib

BG = (14, 17, 22)
BG2 = (34, 40, 52)
GOLD = (232, 182, 76)
PHI = (1 + 5 ** 0.5) / 2


def png(path, w, h, px):
    raw = b''.join(b'\x00' + bytes(px[y * w * 4:(y + 1) * w * 4]) for y in range(h))
    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(data)


def spiral_arcs(x, y, w, h, n=7):
    """Các cung 1/4 của xoắn ốc vàng trong hình chữ nhật tỉ lệ phi (ngang)."""
    arcs = []
    for i in range(n):
        d = i % 4
        if d == 0:   # cắt hình vuông bên trái
            s = h; arcs.append((x + s, y + s, s, math.pi, 1.5 * math.pi)); x += s; w -= s
        elif d == 1:  # trên
            s = w; arcs.append((x, y + s, s, 1.5 * math.pi, 2 * math.pi)); y += s; h -= s
        elif d == 2:  # phải
            s = h; arcs.append((x + w - s, y, s, 0, 0.5 * math.pi)); w -= s
        else:         # dưới
            s = w; arcs.append((x + s, y + h - s, s, 0.5 * math.pi, math.pi)); h -= s
    return arcs


def dist_arc(px, py, a):
    cx, cy, r, a0, a1 = a
    ang = math.atan2(py - cy, px - cx) % (2 * math.pi)
    lo, hi = a0 % (2 * math.pi), a1 % (2 * math.pi) or 2 * math.pi
    inside = lo <= ang <= hi if lo < hi else (ang >= lo or ang <= hi)
    if inside:
        return abs(math.hypot(px - cx, py - cy) - r)
    e0 = (cx + r * math.cos(a0), cy + r * math.sin(a0)); e1 = (cx + r * math.cos(a1), cy + r * math.sin(a1))
    return min(math.hypot(px - e0[0], py - e0[1]), math.hypot(px - e1[0], py - e1[1]))


def dist_seg(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def render(S, safe, rounded):
    """safe: tỉ lệ vùng an toàn (maskable 0.62), rounded: bo góc nền."""
    px = bytearray(S * S * 4)
    c = S / 2
    box = S * safe
    L, T = c - box / 2, c - box / 2
    stroke = box * 0.055
    # khung ngắm: 4 góc chữ L
    arm = box * 0.26
    segs = []
    for (cx, cy, sx, sy) in ((L, T, 1, 1), (L + box, T, -1, 1), (L, T + box, 1, -1), (L + box, T + box, -1, -1)):
        segs.append((cx, cy, cx + sx * arm, cy)); segs.append((cx, cy, cx, cy + sy * arm))
    # xoắn ốc trong hcn phi đặt giữa khung
    sw = box * 0.78; sh = sw / PHI
    arcs = spiral_arcs(c - sw / 2, c - sh / 2, sw, sh)
    sstroke = box * 0.045
    rad = S * 0.22 if rounded else 0
    for y in range(S):
        for x in range(S):
            fx, fy = x + 0.5, y + 0.5
            # nền gradient tròn nhẹ
            t = min(1, math.hypot(fx - c, fy - c * 0.8) / (S * 0.75))
            col = [BG2[k] + (BG[k] - BG2[k]) * t for k in range(3)]
            a = 1.0
            if rad:
                qx = max(abs(fx - c) - (c - rad), 0); qy = max(abs(fy - c) - (c - rad), 0)
                d = math.hypot(qx, qy) - rad
                a = max(0.0, min(1.0, 0.5 - d))
            dmin = min(dist_seg(fx, fy, *s) for s in segs) - stroke / 2
            cov = max(0.0, min(1.0, 0.5 - dmin))
            if cov < 1:
                ds = min(dist_arc(fx, fy, ar) for ar in arcs) - sstroke / 2
                cov = max(cov, max(0.0, min(1.0, 0.5 - ds)))
            for k in range(3):
                col[k] = col[k] * (1 - cov) + GOLD[k] * cov
            i = (y * S + x) * 4
            px[i:i + 4] = bytes((int(col[0] + 0.5), int(col[1] + 0.5), int(col[2] + 0.5), int(a * 255 + 0.5)))
    return px


def main():
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'icons')
    os.makedirs(out, exist_ok=True)
    for name, S, safe, rounded in (('icon-192.png', 192, 0.72, True), ('icon-512.png', 512, 0.72, True),
                                   ('maskable-512.png', 512, 0.58, False), ('apple-touch-icon.png', 180, 0.7, False)):
        png(os.path.join(out, name), S, S, render(S, safe, rounded))
        print('icons/' + name)


if __name__ == '__main__':
    main()
