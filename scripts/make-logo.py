"""Generates the Hit or Miss pixel emblem (32x32) as client/public/logo.svg.
Run: python3 scripts/make-logo.py"""
import math
N = 32
px = {}
def put(x, y, c):
    if 0 <= x < N and 0 <= y < N: px[(x, y)] = c

BG, OUT = '#0d0a14', '#1b1226'
# Rounded dark tile with a purple rim
for y in range(N):
    for x in range(N):
        corner = min(x, N - 1 - x) + min(y, N - 1 - y)
        if corner < 3 and min(x, N-1-x) < 2 and min(y, N-1-y) < 2: continue
        rim = x in (0, N - 1) or y in (0, N - 1) or (corner == 3 and min(x, N-1-x) < 2 and min(y, N-1-y) < 2)
        put(x, y, '#b388ff' if rim else BG)
# Bullseye
cx, cy = 15.5, 16.5
for y in range(1, N - 1):
    for x in range(1, N - 1):
        d = math.hypot(x - cx, y - cy)
        if d > 13: continue
        if d > 12: c = OUT
        elif d > 9.5: c = '#ff6ec7'
        elif d > 7.5: c = '#2b1a3d'
        elif d > 5: c = '#39ff14'
        elif d > 3: c = '#2b1a3d'
        else: c = '#ffd23f'
        put(x, y, c)
# Joint stuck in the bullseye, lit end out to the top-right
def thick_line(x0, y0, x1, y1, c, w):
    steps = int(max(abs(x1 - x0), abs(y1 - y0)) * 2) + 1
    for i in range(steps + 1):
        t = i / steps
        x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        for dx in range(w):
            for dy in range(w):
                put(round(x - (w - 1) / 2 + dx), round(y - (w - 1) / 2 + dy), c)
thick_line(18, 15, 26, 7, OUT, 4)
thick_line(18, 15, 26, 7, '#f3ead8', 2)
for (x, y) in [(18, 15), (19, 15), (18, 14)]: put(x, y, '#d4a65e')  # crutch, just touching the bullseye
for (x, y) in [(25, 7), (26, 7), (25, 8), (26, 6)]: put(x, y, '#ff7a3f')  # ember
put(26, 7, '#fff3a0'); put(27, 6, '#ffd23f')
# Smoke curl rising off the ember
for (x, y) in [(27, 5), (27, 4), (28, 3), (27, 2), (26, 3), (25, 2)]: put(x, y, '#d6d1e6')
rects = ''.join(f'<rect x="{x}" y="{y}" width="1" height="1" fill="{c}"/>' for (x, y), c in sorted(px.items()))
svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {N} {N}" shape-rendering="crispEdges">{rects}</svg>'
open('client/public/logo.svg', 'w').write(svg)
print(len(px), 'pixels,', len(svg), 'bytes')
