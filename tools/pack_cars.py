# The two saloon bodies from the campus tower scene, with the painted panels marked so each car can get its own colour.
import json, base64, sys, numpy as np
S = json.load(open(sys.argv[1] + '/scene.json')); B = base64.b64decode(json.load(open(sys.argv[1] + '/mesh.json'))['b']); arr = lambda n: np.frombuffer(B, dtype=S['idx'][n][2], count=S['idx'][n][1], offset=S['idx'][n][0]); out = {}
for k in ('car0', 'car1'):
    p, c, i = arr(k + '.p').reshape(-1, 3), arr(k + '.c').reshape(-1, 3), arr(k + '.i'); u, n = np.unique(c, axis=0, return_counts=True); print(k, [(tuple(map(int, a)), int(b)) for a, b in sorted(zip(u, n), key=lambda q: -q[1])][:8], p.min(0), p.max(0), len(i) // 3)
    f = p[i].reshape(-1, 3, 3); N = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]); V = np.zeros_like(p); [np.add.at(V, i[j::3], N) for j in range(3)]; V /= np.maximum(np.linalg.norm(V, axis=1, keepdims=True), 1e-9); paint = u[n.argmax()]
    out[k] = dict(p=np.round(p, 3).ravel().tolist(), n=np.round(V, 2).ravel().tolist(), c=c.ravel().tolist(), i=i.tolist(), paint=paint.tolist())
json.dump(out, open('assets/city/cars.json', 'w'), separators=(',', ':'))
