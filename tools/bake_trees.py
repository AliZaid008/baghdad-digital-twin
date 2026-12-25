# Photographs the film's palms and trees from four heights, so the city can plant thousands of them as flat cards.
import sys, json, math, numpy as np, bpy
sys.path.insert(0, '/root/film/src'); import uob
from mathutils import Vector
from PIL import Image
from scipy.ndimage import distance_transform_edt
OUT, N = sys.argv[1], 256; EL = (6, 28, 52, 80); KEYS = ['palm0', 'palm1', 'palm2', 'palm3', 'tree0', 'tree1', 'tree2']
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; PL = uob.plants(1.5, .85)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
cd = bpy.data.cameras.new('c'); cd.type = 'ORTHO'; cd.clip_end = 500; cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam
r = sc.render; r.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 4; r.film_transparent = True; r.resolution_x = r.resolution_y = N
r.image_settings.file_format = 'OPEN_EXR'; r.image_settings.color_mode = 'RGBA'; r.image_settings.color_depth = '32'; r.filepath = '/tmp/imp.exr'; sc.view_settings.view_transform = 'Raw'
atlas = np.zeros((N * len(EL), N * len(KEYS), 4), 'f4'); info = []
for i, k in enumerate(KEYS):
    me = PL[k]; o = bpy.data.objects.new(k, me); sc.collection.objects.link(o); c = np.empty(len(me.vertices) * 3, 'f4'); me.vertices.foreach_get('co', c); c = c.reshape(-1, 3); h = c[:, 2].max(); rad = np.hypot(c[:, 0], c[:, 1]).max(); s = max(h, 2 * rad) * 1.04; info.append([round(float(s / h), 3), round(float(rad / h), 3)])
    for j, e in enumerate(EL):
        a = math.radians(e); d = Vector((0, -math.cos(a), math.sin(a))); t = Vector((0, 0, h / 2)); cam.location = t + d * 100; cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); cd.ortho_scale = s
        bpy.ops.render.render(write_still=True); im = bpy.data.images.load('/tmp/imp.exr', check_existing=False); px = np.empty(N * N * 4, 'f4'); im.pixels.foreach_get(px); bpy.data.images.remove(im)
        px = px.reshape(N, N, 4)[::-1]; atlas[j * N:(j + 1) * N, i * N:(i + 1) * N] = px
    bpy.data.objects.remove(o); print(k, info[-1], len(me.polygons), flush=True)
A = np.clip(atlas[..., 3], 0, 1); C = atlas[..., :3] / np.maximum(A, 1e-3)[..., None]
ii = distance_transform_edt(A < .35, return_distances=False, return_indices=True); C = C[ii[0], ii[1]]
C = np.clip(C, 0, 1); C = np.where(C <= .0031308, C * 12.92, 1.055 * C ** (1 / 2.4) - .055)
Image.fromarray((np.dstack([C, A]) * 255 + .5).astype('u1'), 'RGBA').save(OUT + '/trees.webp', quality=82, alpha_quality=80, method=6, exact=True)
print(json.dumps(info))
