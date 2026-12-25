# Planting where the land cover says green but no single trees are mapped: x, y in metres, height in decimetres, kind (0-3 palm, 4-6 tree).
import sys, json, numpy as np
from scipy.spatial import cKDTree
SRC, OUT = sys.argv[1], sys.argv[2]; X0, X1, Y0, Y1 = -4300, 3300, -3100, 3700; P = 1.6
cls = np.load(SRC + '/cls.npy'); gv = np.load(SRC + '/grove.npy'); r = np.random.default_rng(4); S = json.load(open('scene.json'))
road = [np.array(q[1:], float).reshape(-1, 2) for q in S['r']]; rp = np.concatenate([np.concatenate([a + (b - a) * t for a, b in zip(q[:-1], q[1:]) for t in [np.linspace(0, 1, max(2, int(np.linalg.norm(b - a) / 6)))[:, None]]]) for q in road if len(q) > 1])
c = np.array([[sum(b[3::2]) / len(b[3::2]), sum(b[4::2]) / len(b[4::2])] for b in S['b']]); rad = np.array([np.hypot(max(b[3::2]) - min(b[3::2]), max(b[4::2]) - min(b[4::2])) / 2 for b in S['b']])
gi, gj = np.nonzero(np.isin(cls, (1, 2, 3))); k = r.permutation(len(gi))[:int(len(gi) * .016)]; A = np.c_[X0 + gj[k] * P, Y1 - gi[k] * P]
gx, gy = np.meshgrid(np.arange(X0 + 4, X1 - 4, 9.5), np.arange(Y0 + 4, Y1 - 4, 9.5)); B = np.c_[gx.ravel(), gy.ravel()] + r.uniform(-1.8, 1.8, (gx.size, 2)); p = gv[np.clip(((Y1 - B[:, 1]) / P).astype(int), 0, gv.shape[0] - 1), np.clip(((B[:, 0] - X0) / P).astype(int), 0, gv.shape[1] - 1)]; B = B[r.random(len(B)) < p * .7]
out = []
for Q, grove in ((A, 0), (B, 1)):
    d, _ = cKDTree(rp).query(Q); Q = Q[d > 6]; d, i = cKDTree(c).query(Q, k=4); Q = Q[(d > rad[i] + 1.5).all(1)]
    n = len(Q); palm = r.random(n) < (.72 if grove else .22); kind = np.where(palm, r.integers(0, 4, n), r.integers(4, 7, n)); h = np.where(palm, r.uniform(7, 12, n), r.uniform(4.5, 8.5, n)); out.append(np.c_[Q, h * 10, kind])
o = np.concatenate(out).round().astype('<i2'); o.tofile(OUT + '/plants.bin'); print([len(q) for q in out], o.nbytes)
