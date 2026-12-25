# Paints what the 3D city needs from the twin's own data: ground colour, water, sky visibility and street light.
# Run ground.py twice first (inner and outer extent), then this. Output goes to assets/city.
import json, sys, numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, zoom
Image.MAX_IMAGE_PIXELS = None
SRC, OUT = sys.argv[1], sys.argv[2]
S = json.load(open('scene.json'))
X0, X1, Y0, Y1 = -4300, 3300, -3100, 3700

def grade_ground(a):
    return a

for name, size in (('ground', (4096, 3665)), ('ground_s', (2048, 1832))):
    im = Image.open(f'{SRC}/ground.png').convert('RGB').resize(size, Image.LANCZOS)
    im.save(f'{OUT}/{name}.webp', quality=78, method=6)
Image.open(f'{SRC}/ground_far.png').convert('RGB').resize((1024, 934), Image.LANCZOS).save(f'{OUT}/ground_far.webp', quality=80, method=6)

# how much sky each spot sees between the buildings, from a 2 m height map
P = 2.0; W, H = int((X1 - X0) / P), int((Y1 - Y0) / P)
hm = Image.new('F', (W, H)); d = ImageDraw.Draw(hm)
for b in sorted(S['b'], key=lambda b: b[0]):
    q = [((b[i] - X0) / P, (Y1 - b[i + 1]) / P) for i in range(3, len(b), 2)]
    if len(q) > 2: d.polygon(q, fill=float(b[0]))
hm = np.asarray(hm)
vis = np.zeros((H, W), 'f4'); dirs = 16
for k in range(dirs):
    a = 2 * np.pi * k / dirs; best = np.zeros((H, W), 'f4')
    for s in (1, 2, 3, 4, 6, 9, 13, 20, 32):
        dx, dy = int(round(np.cos(a) * s)), int(round(np.sin(a) * s))
        sh = np.zeros_like(hm); ys, yd = slice(max(0, dy), min(H, H + dy)), slice(max(0, -dy), min(H, H - dy))
        xs, xd = slice(max(0, dx), min(W, W + dx)), slice(max(0, -dx), min(W, W - dx)); sh[yd, xd] = hm[ys, xs]
        best = np.maximum(best, sh / (np.hypot(dx, dy) * P))
    vis += 1 / (1 + best * best)
vis /= dirs
# under a footprint the value is never seen on the ground, but walls read it at their foot: spread the outside in
out = (hm < .5).astype('f4'); n = gaussian_filter(vis * out, 1.6) / np.maximum(gaussian_filter(out, 1.6), 1e-3); vis = np.where(out > 0, vis, np.where(gaussian_filter(out, 1.6) > 1e-3, n, .6))
vis = gaussian_filter(vis, .6)
t = Image.new('L', (W, H)); d = ImageDraw.Draw(t)
for x, y, h in S['t']:
    r = min(5, max(1.6, h * .3)); u, v = (x - X0) / P, (Y1 - y) / P; d.ellipse((u - r / P, v - r / P, u + r / P, v + r / P), fill=255)
vis *= 1 - .42 * gaussian_filter(np.asarray(t) / 255., .8)

# lamp light along the streets, wider and stronger on the main roads
lamp = np.zeros((H, W), 'f4')
for cls, amp, sig in ((2, 1., 7), (1, .75, 4.5), (0, .30, 2.6)):
    im = Image.new('L', (W, H)); d = ImageDraw.Draw(im)
    for r in S['r']:
        if r[0] == cls: d.line([((r[i] - X0) / P, (Y1 - r[i + 1]) / P) for i in range(1, len(r) - 1, 2)], fill=255, width=[2, 4, 8][cls])
    lamp = np.maximum(lamp, gaussian_filter(np.asarray(im) / 255., sig) * amp * 1.5)
water = np.asarray(Image.open(f'{SRC}/water.png').resize((W, H), Image.BICUBIC)) / 255.
m = np.stack([water, np.clip(vis, 0, 1), np.clip(lamp, 0, 1)], -1)
m = Image.fromarray((m * 255 + .5).astype('u1'))
m.resize((2048, 1832), Image.LANCZOS).save(f'{OUT}/mask.webp', quality=88, method=6)
print('sky visibility', vis[hm < .5].mean(), 'lamp', lamp.mean())

# facades: six walls, two shop rows, one yard wall; the second image says which windows are lit
L = ['wall0', 'wall1', 'wall2', 'wall3', 'wall4', 'wall5', 'shop0', 'shop1', 'yard0']; E = ['lit0', 'lit1', 'lit2', 'lit3', 'lit4', 'lit5', 'shoplit0', 'shoplit1', 'yardlit0']
for names, fn, q in ((L, 'walls', 80), (E, 'walls_lit', 80)):
    o = Image.new('RGB', (1024, 512 * 9)); [o.paste(Image.open(f'{SRC}/{n}.png').convert('RGB').resize((1024, 512), Image.LANCZOS), (0, 512 * i)) for i, n in enumerate(names)]
    o.save(f'{OUT}/{fn}.webp', quality=q, method=6)

# one tiling noise picture: broad stains, fine grain, water ripples, cloud
r = np.random.default_rng(5); N = 512
def ns(sig, seed, oct=4):
    a = np.zeros((N, N)); g = np.random.default_rng(seed)
    for o in range(oct): b = gaussian_filter(g.normal(0, 1, (N, N)), max(.4, sig / 2 ** o), mode='wrap'); a += b / b.std() * .62 ** o
    a /= a.std(); return np.clip(.5 + a * .19, 0, 1)
Image.fromarray((np.stack([ns(24, 1), ns(5, 2, 3), ns(14, 3, 5)], -1) * 255).astype('u1')).save(f'{OUT}/noise.webp', quality=90, method=6)
