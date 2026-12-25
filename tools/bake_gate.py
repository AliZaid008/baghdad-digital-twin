# The university entrance for the city: the arch from the campus page, set on its mapped spot,
# with the canopies, pools, kerbs and planting laid out from the map.
# python bake_gate.py            reads assets/uob/gate and scene.json, writes assets/city/gate.bin, gate.webp, gate_night.webp, gate_ground.webp
import gzip, json, math, os
import numpy as np
from PIL import Image
import bpy  # noqa: F401, brings mathutils with it
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC, OUT = ROOT + '/assets/uob/gate/', ROOT + '/assets/city/'
rng = np.random.default_rng(5)

# local frame: the arch stands at 0,0, +z looks out to the street, x runs across the road
C = np.array([-1639.7, -1019.3])
Z = np.array([.9, .435]) / math.hypot(.9, .435)
X = np.array([-Z[1], Z[0]])
to_map = lambda x, z: C + X * x + Z * z
def to_local(p):
    d = np.asarray(p, float) - C
    return d @ X, d @ Z

S = json.load(open(SRC + 'scene.json'))
raw = gzip.open(SRC + 'mesh.bin').read()
def arr(k):
    o, n, d = S['idx'][k]
    return np.frombuffer(raw, dtype=d, count=n, offset=o)

# ---------------------------------------------------------------- layout, metres
POOL = [(-13.4, -5.15, -10.0, 14.5), (5.15, 23.0, -10.2, 14.9)]
LEFT, RIGHT = (-57.6, -4.9, -42.0, -30.4), (5.2, 17.8, -39.6, -32.2)
ROOF = 4.5
# the three roads west of the pool, as Ali knows them: 1 ends at the women's checkpoint, cars use only 2, 3 ends at the men's
R1, R2, R3 = (-42.0, -35.0), (-34.0, -26.4), (-25.4, -18.4)
FRONT, NEAR = -28.5, 35.0
mid = lambda r: (r[0] + r[1]) / 2
# road classes for the site: 0 side street, 1 street, 2 footpath, 3 a road closed to cars, 4 the cars' road through the gate,
# one way, out to the street, 5 its last metres across the street, driven but not drawn
NEW = [(3, [(mid(R1), 37.5), (mid(R1), FRONT - 1)]), (3, [(mid(R3), 37.5), (mid(R3), FRONT - 1)]),
       (4, [(-36.5, -86.9), (-36.6, -79), (-35.6, -67), (-32.6, -55), (-30.4, -46), (mid(R2), -38), (mid(R2), 0), (mid(R2), 37)]), (5, [(mid(R2), 37), (mid(R2), 40.1)]),
       (1, [(-0.4, 40.6), (-26.8, 40.0), (mid(R2), 40.1), (-39.3, 40.6), (-47.8, 39.9), (-56.3, 41.3), (-63.9, 43.2), (-71.9, 46.0), (-79.0, 49.2), (-83.8, 54.7), (-87.8, 62.8), (-88.4, 78.0), (-88.4, 84.7), (-87.8, 90.5)]),
       (2, [(mid(R1), FRONT - 8), (-40.6, -46), (-42.2, -56), (-42.4, -80), (-42.4, -86.3), (-47.7, -86.7), (-48.7, -89.4)]),
       (2, [(mid(R3), FRONT - 8), (-22.6, -46), (-26.4, -66), (-28.0, -80), (-28.1, -90.5)]),
       (2, [(-24.9, 150.9), (-26.7, 145.6), (-28.1, 141.6), (-31.3, 136.7), (-34.6, 127.3), (-27.3, 66.4), (-27.0, 46)]),
       (0, [(0.1, -24.7), (-17.6, -24.2)])]
DROP = [14914, 14915, 15050, 15572, 15595, 15594, 14850, 14678]     # the map's pieces these replace
STONE, DARK, WHITE, YELLOW, RED = (.50, .43, .335), (.03, .04, .045), (.66, .63, .57), (.60, .33, .035), (.42, .045, .03)
STEEL, ROOFC, PANEL = (.035, .036, .038), (.47, .40, .31), (.56, .50, .41)
P, T, COL, KIND = [], [], [], []       # KIND: 0 plain, 1 glass that is lit at night, 2 a lamp globe

def quad(o, u, v, col, kind=0, step=1.6):
    o, u, v = map(np.array, (o, u, v))
    n, m = max(1, int(np.linalg.norm(u) / step)), max(1, int(np.linalg.norm(v) / step))
    b = len(P)
    for j in range(m + 1):
        for i in range(n + 1):
            P.append(o + u * i / n + v * j / m); COL.append(col); KIND.append(kind)
    for j in range(m):
        for i in range(n):
            a = b + j * (n + 1) + i
            T.extend([(a, a + 1, a + n + 2), (a, a + n + 2, a + n + 1)])

def box(x0, x1, y0, y1, z0, z1, col, kind=0, step=1.6, floor=False):
    a, b, c = x1 - x0, y1 - y0, z1 - z0
    quad((x0, y0, z1), (a, 0, 0), (0, b, 0), col, kind, step)
    quad((x1, y0, z0), (-a, 0, 0), (0, b, 0), col, kind, step)
    quad((x1, y0, z1), (0, 0, -c), (0, b, 0), col, kind, step)
    quad((x0, y0, z0), (0, 0, c), (0, b, 0), col, kind, step)
    quad((x0, y1, z1), (a, 0, 0), (0, 0, -c), col, kind, step)
    if floor: quad((x0, y0, z0), (a, 0, 0), (0, 0, c), col, kind, step)

for x0, x1, z0, z1 in POOL:
    for q in ((x0, x1, z0, z0 + .42), (x0, x1, z1 - .42, z1), (x0, x0 + .42, z0 + .42, z1 - .42), (x1 - .42, x1, z0 + .42, z1 - .42)):
        box(q[0], q[1], 0, .46, q[2], q[3], WHITE)

LIGHTS = []                              # x, y, z, strength
def canopy(x0, x1, z0, z1, skip):
    box(x0, x1, ROOF, ROOF + .85, z0, z1, ROOFC, floor=True)
    box(x0 + .25, x1 - .25, ROOF + .85, ROOF + 1.0, z0 + .25, z1 - .25, PANEL, step=6)
    n = round((x1 - x0 - 1) / 5.2)
    for i in range(n + 1):
        x = x0 + .5 + (x1 - x0 - 1) * i / n
        if any(a < x < b for a, b in skip): continue
        for z in (z0 + .7, z1 - .7): box(x - .22, x + .22, 0, ROOF, z - .22, z + .22, STONE, step=.9)
    for i in range(int((x1 - x0) / 5)): LIGHTS.append((x0 + 2.5 + 5 * i, ROOF - .25, (z0 + z1) / 2, 3.2))
def room(x0, x1, z0, z1, h, win):
    box(x0, x1, 0, h, z0, z1, STONE)
    n = max(1, round((x1 - x0) / 2.1)); w = (x1 - x0) / n
    for i in range(n): box(x0 + w * i + .3, x0 + w * (i + 1) - .3, 1.0, 2.8, z1, z1 + win, DARK, 1)
def booth(x0, x1, z0, z1):
    box(x0, x1, 0, .95, z0, z1, STONE); box(x0 + .1, x1 - .1, .95, 2.7, z0 + .1, z1 - .1, DARK, 1); box(x0, x1, 2.7, 3.2, z0, z1, STONE, floor=True)

def checkpoint(r, women):
    x, z = mid(r), FRONT; a, b = x - 3.7, x + 3.7
    box(a, b, 0, 3.5, z - 7.5, z - .3, STONE)                               # the search room, its door in the middle
    box(a - .15, b + .15, 3.5, 3.95, z - 7.7, z, PANEL, floor=True)
    box(a, x - 1.0, 0, 3.5, z - .3, z, STONE); box(x + 1.0, b, 0, 3.5, z - .3, z, STONE); box(x - 1.0, x + 1.0, 2.35, 3.5, z - .3, z, STONE)
    quad((x - 1.0, 0, z - .28), (2, 0, 0), (0, 2.35, 0), DARK, 1)
    for s in (-1, 1): box(x + s * 2.35 - .7, x + s * 2.35 + .7, 1.7 if women else 1.1, 2.5, z, z + .05, DARK, 1)
    box(x - 3.2, x + 3.2, 2.9, 3.12, z + .02, z + 4.6, ROOFC, floor=True)   # shade over the queue
    for s in (-1, 1): box(x + s * 2.95 - .09, x + s * 2.95 + .09, 0, 2.9, z + 4.2, z + 4.38, STEEL, step=1)
    if women: box(x - 1.7, x + 1.7, 0, 2.15, z + 2.3, z + 2.5, PANEL, step=.8)   # a screen, so nobody sees in from the road
    else:
        for s in (-.62, .62):                                               # two walk-through frames
            for t in (-.5, .42): box(x + s + t, x + s + t + .08, 0, 2.2, z + 1.4, z + 1.95, STEEL, step=1)
            box(x + s - .5, x + s + .5, 2.1, 2.26, z + 1.4, z + 1.95, STEEL, step=1)
    for s in (-1, 1):                                                       # rails that make a line of the queue
        q = 2.1 if women else 1.35
        for h in (.55, 1.0): box(x + s * q - .03, x + s * q + .03, h, h + .06, z + (2.6 if women else 2.1), z + 9, STEEL, step=3)
        for i in range(4): box(x + s * q - .035, x + s * q + .035, 0, 1.06, z + 2.7 + i * 2.05, z + 2.77 + i * 2.05, STEEL, step=3)
    for i in range(5): box(r[0] + .9 + i * 1.3 - .1, r[0] + .9 + i * 1.3 + .1, 0, .82, NEAR - .1, NEAR + .1, YELLOW if i % 2 else WHITE, step=3)
    LIGHTS.append((x, 2.8, z + 2.6, 3.0)); LIGHTS.append((x - 2.5, 3.6, z + .8, 1.4)); LIGHTS.append((x + 2.5, 3.6, z + .8, 1.4))
canopy(*LEFT, [(-34.2, -26.2)]); canopy(*RIGHT, [])
checkpoint(R1, True); checkpoint(R3, False)
for x0, x1 in ((R1[1], R2[0]), (R2[1], R3[0])):                             # islands between the roads
    box(x0 + .16, x1 - .16, 0, .2, -28, 33, PANEL, step=2)
    for s, x in ((0, x0), (1, x1 - .16)):
        for i in range(43): box(x, x + .16, 0, .24, -27.6 + i * 1.4, -27.6 + i * 1.4 + 1.36, WHITE if i % 2 else YELLOW, step=9)
for x in ((R1[1] + R2[0]) / 2, (R2[1] + R3[0]) / 2):                        # no way in for cars from the street
    box(x - .05, x + .05, 0, 2.95, 33.3, 33.4, STEEL, step=3); b = len(P); P.append(np.array((x, 2.55, 33.47))); COL.append((.50, .02, .02)); KIND.append(0)
    for i in range(20): P.append(np.array((x + .42 * math.cos(i * math.pi / 10), 2.55 + .42 * math.sin(i * math.pi / 10), 33.47))); COL.append((.50, .02, .02)); KIND.append(0)
    for i in range(20): T.append((b, b + 1 + i, b + 1 + (i + 1) % 20))
    box(x - .3, x + .3, 2.48, 2.62, 33.47, 33.49, (.8, .78, .74), step=3)
room(-48.7, -43.0, -25, -16.1, 3.5, .06)                                    # the guard room beside road 1, on its mapped spot
room(-17.2, -10, -39.5, -33.5, ROOF, .06); room(9.4, 14.2, -38, -33.6, ROOF, .06)
booth(-8.8, -6.1, -37.6, -34); booth(-47, -44.4, -37.6, -34)
# the name wall and its two posts
box(8.4, 18.6, 0, 2.7, -17.2, -16.6, STONE); box(8.0, 8.5, 0, 3.1, -17.4, -16.4, PANEL); box(18.5, 19, 0, 3.1, -17.4, -16.4, PANEL)
# raised barriers beside the lanes
for x, z, s in ((-4.95, -29.4, -1), (4.95, -31.2, 1), (-34.4, -26.6, -1), (-26.0, -26.6, 1)):
    box(x - .18, x + .18, 0, 1.05, z - .18, z + .18, STEEL)
    for i in range(8):
        y, d = 1.0 + i * .52, s * i * .07
        box(x + d - .05, x + d + .05, y, y + .52, z - .05, z + .05, RED if i % 2 else WHITE, step=9)
# flagpole
FLAG = (-19.0, 34.0, -46.5)
box(FLAG[0] - 1, FLAG[0] + 1, 0, .5, FLAG[2] - 1, FLAG[2] + 1, WHITE)
for i in range(6):
    r0, y0, y1 = .26 - .03 * i, .5 + 33.5 * i / 6, .5 + 33.5 * (i + 1) / 6
    box(FLAG[0] - r0 / 2, FLAG[0] + r0 / 2, y0, y1, FLAG[2] - r0 / 2, FLAG[2] + r0 / 2, STEEL, step=9)
# painted kerbs, left out where the arch stands
for s in (-1, 1):
    k = 0; z = -29.0
    while z < 31:
        if abs(z + .7) > 3.6: box(s * 4.55 - .16, s * 4.55 + .16, 0, .2, z, z + 1.36, WHITE if k % 2 else YELLOW, step=9)
        z += 1.4; k += 1

lamp = arr('lamp.p').reshape(-1, 3), arr('lamp.i').reshape(-1, 3)
LAMPS = [(s * 6.4, z) for s in (-1, 1) for z in (17.6, 22.2, 26.8, 31, -13, -18, -23, -27.6)] + [(-15, -9), (-15, 2), (-15, 13), (24.7, -9), (24.7, 2), (24.7, 13)]
for x, z in LAMPS:
    b = len(P)
    for q in lamp[0]: P.append(q * 1.25 + (x, 0, z)); COL.append(STEEL); KIND.append(0)
    T.extend([tuple(int(v) + b for v in t) for t in lamp[1]])
    b, n = len(P), 8
    for j in range(5):
        for i in range(n):
            a, e = i * 2 * math.pi / n, math.pi * j / 4
            P.append(np.array((x + .26 * math.sin(e) * math.cos(a), 3.72 + .26 * math.cos(e), z + .26 * math.sin(e) * math.sin(a)))); COL.append((.8, .77, .7)); KIND.append(2)
    for j in range(4):
        for i in range(n):
            a, c, d, e = b + j * n + i, b + j * n + (i + 1) % n, b + (j + 1) * n + i, b + (j + 1) * n + (i + 1) % n
            T.extend([(a, c, e), (a, e, d)])
    LIGHTS.append((x, 3.75, z, 1.5))

P, T, COL, KIND = np.array(P, np.float32), np.array(T, np.uint32), np.array(COL, np.float32), np.array(KIND, np.uint8)

# ---------------------------------------------------------------- arch and lettering
AP, AI, AU = arr('A.p').reshape(-1, 3), arr('A.i').reshape(-1, 3), arr('A.u').reshape(-1, 2)
TP, TI = arr('T.p').reshape(-1, 3), arr('T.i').reshape(-1, 3)

# ---------------------------------------------------------------- open sky and lamp light, by rays
V = np.concatenate([P, AP, [[-90, 0, -90], [90, 0, -90], [90, 0, 90], [-90, 0, 90]]]); n0, n1 = len(P), len(P) + len(AP)
F = np.concatenate([T, AI + n0, [[n1, n1 + 1, n1 + 2], [n1, n1 + 2, n1 + 3]]])
bvh = BVHTree.FromPolygons([Vector(v) for v in V.tolist()], F.tolist())
def normals(p, t):
    n = np.zeros_like(p, dtype=np.float64); c = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    for k in range(3): np.add.at(n, t[:, k], c)
    l = np.linalg.norm(n, axis=1); n[l < 1e-9] = (0, 1, 0)
    return n / np.where(l < 1e-9, 1, l)[:, None]
k = np.arange(28) + .5; r, a = np.sqrt(k / 28), k * 2.39996
HEMI = np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], 1)
def sky(p, n):
    t = np.cross(n, (0, 1, 0) if abs(n[1]) < .9 else (1, 0, 0)); t /= np.linalg.norm(t); b = np.cross(n, t); o = Vector(p + n * .05); s = 0
    for h in HEMI:
        d = Vector(t * h[0] + b * h[1] + n * h[2]); hit = bvh.ray_cast(o, d, 22)
        s += 1 if hit[0] is None or hit[2] >= len(F) - 2 else min(1, hit[3] / 22) * .55
    return s / len(HEMI)
def glow(p, n):
    s = 0
    for x, y, z, e in LIGHTS:
        d = np.array((x, y, z)) - p; q = d @ d
        if q > 260: continue
        l = math.sqrt(q) + 1e-6; c = max(0, d @ n / l) if n is not None else 1
        if c <= 0 or bvh.ray_cast(Vector(p + (n if n is not None else 0) * .05), Vector(d / l), max(.01, l - .5))[0] is not None: continue
        s += e * c / (1 + q * .32)
    return s
PN, AN = normals(P, T), normals(AP, AI)
ao = np.array([sky(p, n) for p, n in zip(P, PN)]); nite = np.array([glow(p, n) for p, n in zip(P, PN)])
aoA = np.array([sky(p, n) for p, n in zip(AP, AN)])
print('solid', len(P), len(T), 'ao', ao.mean().round(2), 'arch', aoA.mean().round(2), 'glow', nite.max().round(2))

# the ground around it: lamp light in red, open sky in green
GX, GZ, N = (-64, 32), (-50, 38), 160
g = np.zeros((N, N, 3), np.uint8); up = np.array((0., 1., 0.))
for j in range(N):
    for i in range(N):
        p = np.array((GX[0] + (i + .5) / N * (GX[1] - GX[0]), .03, GZ[0] + (j + .5) / N * (GZ[1] - GZ[0])))
        g[j, i] = min(255, 255 * math.sqrt(glow(p, up) / 4)), 255 * sky(p, up), 0
Image.fromarray(g).save(OUT + 'gate_ground.webp', quality=88, method=6)

# ---------------------------------------------------------------- planting, clear of the roads and buildings on the map
M = json.load(open(ROOT + '/scene.json'))
ROADS = []
for i, q in enumerate(M['r']):
    L = [to_local((q[i], q[i + 1])) for i in range(1, len(q) - 1, 2)]
    if i not in DROP and any(abs(a) < 160 and abs(b) < 160 for a, b in L): ROADS.append(((3, 4.6, 1.6)[min(q[0], 2)], L))
for c, L in NEW: ROADS.append(((3, 4.6, 1.6, 3.9, 4.2, 4.2)[c], L))
def road(x, z):
    m = 1e9
    for w, L in ROADS:
        for a, b in zip(L, L[1:]):
            a, b = np.array(a), np.array(b); d = b - a; t = np.clip(((x, z) - a) @ d / max(d @ d, 1e-6), 0, 1); m = min(m, np.linalg.norm((x, z) - a - d * t) - w)
    return m
def free(x, z, r):
    for x0, x1, z0, z1 in POOL + [LEFT, RIGHT, (7.5, 19.5, -18, -15.8), (-5.4, 5.4, -30, 34), (-49, -18, -40, 38)]:
        if x0 - r < x < x1 + r and z0 - r < z < z1 + r: return False
    return road(x, z) > r
plants = []                               # map x, y, height, kind (0-3 palms, 4-6 trees)
HP = (9.2, 11, 12.6, 8)
for i in range(4):
    for q in S['ins'][f'palm{i}']:
        if free(q[0], q[2], 1.5) and abs(q[0]) < 62 and q[2] > -62: plants.append((*to_map(q[0], q[2]), HP[i] * q[4], i))
for z in (-13.5, 18.5, 25.5):             # a formal row on each side of the way in
    for s in (-1, 1): plants.append((*to_map(s * 9.2, z), 10.5 + rng.random() * 1.6, int(rng.integers(0, 3))))
for z in (-7, -.5, 6, 12.5):
    plants.append((*to_map(26.8, z), 10 + rng.random() * 2, int(rng.integers(0, 3)))); plants.append((*to_map(-17, z), 9.6 + rng.random() * 2, int(rng.integers(0, 3))))
for i in range(3):
    for q in S['ins'][f'tree{i}']:
        if free(q[0], q[2], 3.5) and -62 < q[2] < -14 and abs(q[0]) < 62: plants.append((*to_map(q[0], q[2]), 7.2 * q[4], 4 + i))
hedge = []                                # x, z, turn, size, kind
def row(x0, z0, x1, z1):
    n = max(1, int(math.hypot(x1 - x0, z1 - z0) / .85))
    for i in range(n + 1): hedge.append((x0 + (x1 - x0) * i / n + rng.normal() * .06, z0 + (z1 - z0) * i / n + rng.normal() * .06, rng.random() * 6.28, .85 + rng.random() * .4, int(rng.integers(0, 3))))
for s in (-1, 1): row(s * 5.5, 16.2, s * 5.5, 30); row(s * 5.5, -11.8, s * 5.5, -28)
row(-14.4, -9.5, -14.4, 14); row(24, -9.7, 24, 14.4); row(8.2, -15.6, 18.8, -15.6)
hedge = [h for h in hedge if road(h[0], h[1]) > .4]
for x in ((R1[1] + R2[0]) / 2, (R2[1] + R3[0]) / 2):
    for i in range(48): hedge.append((x + rng.normal() * .03, -24 + i * 1.15, rng.random() * 6.28, .5 + rng.random() * .16, int(rng.integers(0, 3))))
print('plants', len(plants), 'hedge', len(hedge))

# ---------------------------------------------------------------- pack: json header, then the numbers
head, blob = {}, b''
def put(k, a, d):
    global blob
    a = np.asarray(a).astype(d).ravel(); blob += b'\0' * (-len(blob) % 4); head[k] = [len(blob), len(a), a.dtype.name]; blob += a.tobytes()
q = lambda p: np.round(np.asarray(p) * 250)
put('A.p', q(AP), np.int16); put('A.u', np.round(np.clip(AU, 0, 1) * 65535), np.uint16); put('A.i', AI, np.uint16); put('A.o', aoA * 255, np.uint8)
put('T.p', q(TP), np.int16); put('T.i', TI, np.uint16)
put('M.p', q(P), np.int16); put('M.i', T, np.uint16 if len(P) < 65536 else np.uint32)
put('M.c', np.sqrt(np.clip(COL, 0, 1)) * 255, np.uint8); put('M.o', np.stack([ao * 255, np.sqrt(np.clip(nite / 4, 0, 1)) * 255, KIND], 1), np.uint8)
for i in range(3): put(f'S{i}.p', q(arr(f'shrub{i}.p')), np.int16); put(f'S{i}.i', arr(f'shrub{i}.i'), np.uint16); put(f'S{i}.c', arr(f'shrub{i}.c'), np.uint8)
head['at'] = [*C.tolist(), *Z.tolist()]; head['pool'] = POOL; head['flag'] = FLAG; head['ground'] = [*GX, *GZ]
head['drop'] = DROP; head['roads'] = [[c, *[round(float(v), 2) for p in L for v in to_map(*p)]] for c, L in NEW]
head['signs'] = [[mid(R1), FRONT + .06, 0], [mid(R3), FRONT + .06, 1]]; head['posts'] = [[mid(R1), 3.7, FRONT], [mid(R3), 3.7, FRONT]]
head['roofs'] = [LEFT, RIGHT]; head['lamps'] = LAMPS
head['plants'] = [[round(float(v), 1) for v in p] for p in plants]; head['hedge'] = [[round(float(v), 2) for v in h] for h in hedge]
head['jets'] = [[6.7, z, 2.3, .16, 80] for z in np.arange(-8.4, 13.6, 1.9).round(1).tolist()] + [[-6.7, z, 2.3, .16, 80] for z in np.arange(-8.4, 13.6, 1.9).round(1).tolist()] + [[14.6, 2.3, 7.4, .34, 1000], [-9.9, 2.3, 5.2, .3, 700]]
j = json.dumps(head, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
d = gzip.compress(len(j).to_bytes(4, 'little') + j + blob, 9); open(OUT + 'gate.bin', 'wb').write(d)
Image.open(SRC + 'A_alb.webp').convert('RGB').resize((1536, 1536), Image.LANCZOS).save(OUT + 'gate.webp', quality=84, method=6)
Image.open(SRC + 'A_night.webp').convert('RGB').resize((768, 768), Image.LANCZOS).save(OUT + 'gate_night.webp', quality=84, method=6)
Image.open(SRC + 'flag.webp').convert('RGB').resize((512, 341), Image.LANCZOS).save(OUT + 'flag.webp', quality=88, method=6)
print({f: os.path.getsize(OUT + f) for f in ('gate.bin', 'gate.webp', 'gate_night.webp', 'gate_ground.webp', 'flag.webp')})
