// The university entrance: the arch, its pools, canopies and planting, on their mapped spot. Baked by tools/bake_gate.py.
import * as T from './vendor/three.js';
const V = '?v=20261225e'; // the gate's files change together with this script

const vert = extra => `${extra.head} out vec3 vw; void main(){ vw=position; ${extra.body} gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`;
async function unpack(u) { const b = await (await fetch(u)).arrayBuffer(), h = new Uint8Array(b, 0, 2); return h[0] === 31 && h[1] === 139 ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b; }

// everything the entrance needs, and the road list with its three roads put right
export async function gate(dir) {
  const [bin, ...im] = await Promise.all([unpack(dir + 'gate.bin' + V), ...['gate', 'gate_night', 'gate_ground', 'flag'].map(async f => createImageBitmap(await (await fetch(dir + f + '.webp' + V)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))]);
  const n = new DataView(bin).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, n))), at = 4 + n;
  const roads = list => list.filter((r, i) => !H.drop.includes(i)).concat(H.roads);
  const arr = k => { const [o, l, d] = H[k]; return new { int16: Int16Array, uint16: Uint16Array, uint32: Uint32Array, uint8: Uint8Array }[d](bin, at + o, l); };
  return { H, arr, im, roads };
}
export async function entrance(city, { H, arr, im }) {
  const tex = (b, mip = true) => { const t = new T.Texture(b); t.flipY = false; t.premultiplyAlpha = false; t.generateMipmaps = mip; t.minFilter = mip ? T.LinearMipmapLinearFilter : T.LinearFilter; t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.anisotropy = 8; t.needsUpdate = true; return t; };
  const [X, Y, zx, zy] = H.at, xx = -zy, xy = zx; // local x runs across the road, local z out to the street
  const world = a => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i += 3) { const x = a[i] / 250, z = a[i + 2] / 250; o[i] = X + xx * x + zx * z; o[i + 1] = a[i + 1] / 250; o[i + 2] = -(Y + xy * x + zy * z); } return o; };
  const U = { uAt: { value: new T.Vector4(X, Y, zx, zy) }, uAlb: { value: tex(im[0]) }, uNit: { value: tex(im[1]) }, uGl: { value: tex(im[2]) }, uFlag: { value: tex(im[3]) }, uGb: { value: new T.Vector4(...H.ground) }, uPa: { value: new T.Vector4(...H.pool[0]) }, uPb: { value: new T.Vector4(...H.pool[1]) } };
  const group = [], near = [], mid = new T.Vector3(X, 8, -Y);
  const mesh = (pos, idx, mat, attrs = {}, o = {}) => {
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); for (const k in attrs) g.setAttribute(k, new T.BufferAttribute(...attrs[k])); if (idx) g.setIndex(new T.BufferAttribute(idx, 1)); g.computeBoundingSphere();
    const m = new T.Mesh(g, mat); m.matrixAutoUpdate = false; city.S.add(m); (o.near ? near : group).push(m);
    if (city.SS && !o.flat) { const s = new T.Mesh(g, city.depthMat); s.frustumCulled = false; city.SS.add(s); } if (o.flat) m.userData.flat = true; return m;
  };
  const N = 'vec3 n=normalize(cross(dFdx(vw),dFdy(vw))); vec3 v=normalize(cameraPosition-vw); if(dot(n,v)<0.) n=-n; float d=distance(cameraPosition,vw);';
  const LOC = 'uniform vec4 uAt; vec2 loc(vec3 w){ vec2 q=vec2(w.x,-w.z)-uAt.xy; return vec2(dot(q,vec2(-uAt.w,uAt.z)),dot(q,uAt.zw)); }';

  // the arch: tiled stone, with the floodlights saved from the campus page
  const stone = city.mat(vert({ head: 'in float ao; out vec2 vu; out float va;', body: 'vu=vec2(uv.x,1.-uv.y); va=ao;' }), `in vec3 vw; in vec2 vu; in float va; uniform sampler2D uAlb,uNit; void main(){ ${N}
    vec3 a=texture(uAlb,vu).rgb; a*=a; float g=texture(uNoise,vec2(vw.x+vw.z,vw.y)*.9).g; a*=mix(1.,.84+.32*g,smoothstep(120.,20.,d)); vec3 l=texture(uNit,vu).rgb;
    vec3 c=a*lightOn(n,va,shadow(vw,n))+a*l*l*vec3(2.5,2.1,1.7)*uLights; O=vec4(finish(air(c,d)),1.); }`, { uniforms: U, side: T.DoubleSide });
  mesh(world(arr('A.p')), arr('A.i'), stone, { uv: [arr('A.u'), 2, true], ao: [arr('A.o'), 1, true] });
  // canopies, booths, kerbs, rims, lamps
  const plain = city.mat(vert({ head: 'in vec3 col, inf; out vec3 vc,vi;', body: 'vc=col*col; vi=inf;' }), `in vec3 vw,vc,vi; void main(){ ${N} float k=vi.z*255.; float g=texture(uNoise,vec2(vw.x+vw.z*.7,vw.y+vw.z*.3)*.33).g; vec3 a=vc*(.84+.32*g); float ni=vi.y*vi.y*4.;
    vec3 c=a*lightOn(n,vi.x,shadow(vw,n))+a*vec3(1.,.66,.36)*ni*3.6*uLights; if(k>.5&&k<1.5){ vec3 r=reflect(-v,n); c+=skyBase(abs(r.y))*(.08+.6*pow(1.-max(dot(n,v),0.),4.))+vec3(1.,.66,.34)*.55*uLights; } if(k>1.5) c+=vec3(1.,.70,.38)*2.6*uLights; O=vec4(finish(air(c,d)),1.); }`, { uniforms: U, side: T.DoubleSide });
  mesh(world(arr('M.p')), arr('M.i'), plain, { col: [arr('M.c'), 3, true], inf: [arr('M.o'), 3, true] });
  // the name on the arch
  mesh(world(arr('T.p')), arr('T.i'), city.mat(vert({ head: '', body: '' }), `in vec3 vw; void main(){ ${N} vec3 a=vec3(.030,.021,.015); O=vec4(finish(air(a*lightOn(n,.8,shadow(vw,n))+a*vec3(1.,.7,.4)*.6*uLights,d)),1.); }`, { side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), {}, { near: true, flat: true });

  // the two names over the checkpoint doors
  { const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d'); await document.fonts.load('700 150px Amiri', 'النساء').catch(() => {}); await document.fonts.load('600 60px Plex').catch(() => {});
    g.fillStyle = '#e9dcc2'; g.fillRect(0, 0, 1024, 512); g.fillStyle = '#231a12'; g.textAlign = 'center'; g.textBaseline = 'middle'; [['تفتيش النساء', 'Women'], ['تفتيش الرجال', 'Men']].forEach(([a, e], i) => { g.direction = 'rtl'; g.font = '700 132px Amiri, serif'; g.fillText(a, 672, 112 + i * 256); g.direction = 'ltr'; g.font = '600 66px Plex, "IBM Plex Sans", sans-serif'; g.fillText(e, 200, 136 + i * 256); });
    const t = tex(c), P = [], V = []; for (const [x, z, i] of H.signs) for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { P.push((x + (u - .5) * 3.4) * 250, (3.14 + v * .85) * 250, (z + .04) * 250); V.push(u, (i + 1 - v) / 2); }
    mesh(world(new Float32Array(P)), null, city.mat('out vec3 vw; out vec2 vu; void main(){ vw=position; vu=uv; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', `in vec3 vw; in vec2 vu; uniform sampler2D uSign; void main(){ ${N} vec3 a=texture(uSign,vu).rgb; a*=a; O=vec4(finish(air(a*lightOn(n,.8,shadow(vw,n))+a*vec3(1.,.78,.5)*1.1*uLights,d)),1.); }`, { uniforms: { uSign: { value: t } }, side: T.DoubleSide }), { uv: [new Float32Array(V), 2] }, { near: true, flat: true }); }

  // lawns and paving, fading into the ground picture
  const [gx0, gx1, gz0, gz1] = H.ground, flat = (x0, x1, z0, z1, y) => world(new Float32Array([[x0, z1], [x1, z1], [x1, z0], [x0, z1], [x1, z0], [x0, z0]].flatMap(([x, z]) => [x * 250, y * 250, z * 250])));
  const lawn = mesh(flat(gx0, gx1, gz0, gz1, .02), null, city.mat(vert({ head: '', body: '' }), `in vec3 vw; uniform vec4 uGb,uPa,uPb; uniform sampler2D uGl; ${LOC}
    float box(vec2 p,vec4 b){ vec2 c=vec2(b.x+b.y,b.z+b.w)*.5,h=vec2(b.y-b.x,b.w-b.z)*.5; vec2 q=abs(p-c)-h; return length(max(q,0.))+min(max(q.x,q.y),0.); }
    void main(){ vec2 p=loc(vw); float d=distance(cameraPosition,vw); vec2 u=vec2((p.x-uGb.x)/(uGb.y-uGb.x),(p.y-uGb.z)/(uGb.w-uGb.z)); vec3 g=texture(uGl,u).rgb; vec3 n1=texture(uNoise,vw.xz*.035).rgb,n2=texture(uNoise,vw.xz*.31).rgb,n3=texture(uNoise,vw.xz*1.3).rgb;
      float b=min(box(p,uPa),box(p,uPb)); if(b<-.3) discard; float way=max(abs(p.x)-6.9,-34.-p.y); float pv=smoothstep(.12,-.12,min(b-2.1,way)); pv=max(pv,smoothstep(.12,-.12,box(p,vec4(-42.6,-17.8,-45.,36.)))); float roof=min(box(p,vec4(-59.,-4.,-43.,-29.)),box(p,vec4(4.,19.,-41.,-31.))); pv=max(pv,smoothstep(.2,-.2,roof));
      vec3 lawn=mix(vec3(.060,.085,.022),vec3(.125,.122,.040),smoothstep(.35,.75,n1.r))*(.62+.76*mix(n2.g,n3.g,.5*smoothstep(90.,20.,d)));
      vec2 q=abs(fract(p/.8)-.5); float j=smoothstep(.485-min(.1,fwidth(p.x)),.5,max(q.x,q.y))*smoothstep(90.,30.,d); vec3 pave=vec3(.41,.345,.26)*(.78+.44*n2.r)*(.92+.16*fract(sin(dot(floor(p/.8),vec2(12.9,78.2)))*43758.5))*(1.-.45*j);
      vec3 a=mix(lawn,pave,pv); vec2 e=min(p-uGb.xz,uGb.yw-p); float f=smoothstep(0.,13.,min(e.x,e.y)+6.*(n1.g-.5)); f=max(f,pv*step(0.,min(e.x,e.y)));
      vec3 c=a*lightOn(vec3(0.,1.,0.),mix(.45,1.,g.g),shadow(vw,vec3(0.,1.,0.)))+a*vec3(1.,.66,.36)*g.r*g.r*4.*4.2*uLights; O=vec4(finish(air(c,d)),f); }`, { uniforms: U, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }), {}, { flat: true });
  lawn.renderOrder = -1;
  // pools: still water that takes its picture from the river's mirror
  const water = city.mat(vert({ head: '', body: '' }), `in vec3 vw; uniform sampler2D uRefl; uniform float uReflOn; void main(){ float d=distance(cameraPosition,vw); vec3 v=normalize(cameraPosition-vw); vec2 r=(texture(uNoise,vw.xz*.11+vec2(uTime*.021,-uTime*.017)).gb-.5)+(texture(uNoise,vw.xz*.47-vec2(uTime*.05,uTime*.03)).gr-.5)*.8; vec3 n=normalize(vec3(r.x*.09,1.,r.y*.09));
    vec3 R=reflect(-v,n); float F=.03+.97*pow(1.-max(dot(n,v),0.),5.); vec3 s=skyBase(abs(R.y)*.92+.05); if(uReflOn>.01){ vec2 q=gl_FragCoord.xy/uRes; q.y=1.-q.y; q+=n.xz*vec2(.22,.5); s=mix(s,textureLod(uRefl,q,1.).rgb,uReflOn); }
    vec3 c=vec3(.035,.085,.080)*lightOn(vec3(0.,1.,0.),.9,shadow(vw,vec3(0.,1.,0.)))+s*max(F,.10)+vec3(.30,.56,.50)*.075*uLights; vec3 h=normalize(v+uSunDir); c+=uSunCol*pow(max(dot(n,h),0.),220.)*.3; O=vec4(finish(air(c,d)),1.); }`, { uniforms: U, side: T.DoubleSide });
  for (const [a, b, c, e] of H.pool) mesh(flat(a + .4, b - .4, c + .4, e - .4, .33), null, water, {}, { flat: true });
  // fountains: drops thrown up and falling back
  { const P = [], D = [], Z = []; for (const [x, z, h, sp, c] of H.jets) for (let i = 0, k = city.mobile ? c / 3 : c; i < k; i++) { const a = Math.random() * 6.283, vr = Math.abs((Math.random() + Math.random() + Math.random() - 1.5) * 1.3 * sp), v0 = Math.sqrt(19.62 * h) * (.72 + .28 * Math.random()); P.push(X + xx * x + zx * z, .35, -(Y + xy * x + zy * z)); D.push(Math.cos(a) * vr, v0, Math.sin(a) * vr); Z.push(Math.random(), .6 + Math.random() * .9); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('vel', new T.Float32BufferAttribute(D, 3)); g.setAttribute('zz', new T.Float32BufferAttribute(Z, 2));
    const o = new T.Points(g, city.mat('uniform float uTime; uniform vec2 uRes; in vec3 vel; in vec2 zz; out float va; out vec3 vw; void main(){ float K=2.*vel.y/9.81, t=fract(uTime/K+zz.x)*K; vw=position+vel*t-vec3(0.,4.905*t*t,0.); vec4 m=viewMatrix*vec4(vw,1.); gl_Position=projectionMatrix*m; float s=uRes.y*.075*zz.y/-m.z; gl_PointSize=clamp(s,1.4,14.); va=min(1.,s/1.4)*.55*(1.-.4*t/K); }', 'in float va; in vec3 vw; void main(){ float r=length(gl_PointCoord-.5)*2.; float a=va*smoothstep(1.,.2,r); if(a<.02) discard; vec3 c=vec3(.75)*(uSunCol*.30+uUp*.8+uSide*.5)+vec3(1.,.82,.58)*.55*uLights; O=vec4(finish(air(c,distance(cameraPosition,vw))),a); }', { transparent: true, depthWrite: false }));
    o.frustumCulled = false; o.renderOrder = 3; o.userData.flat = true; city.S.add(o); near.push(o); }
  // the lamps' halo after dusk
  { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(H.lamps.flatMap(([x, z]) => [X + xx * x + zx * z, 3.75, -(Y + xy * x + zy * z)]), 3));
    const o = new T.Points(g, city.mat('uniform vec2 uRes; uniform float uLights; void main(){ vec4 m=viewMatrix*vec4(position,1.); m.xyz*=1.-.5/length(m.xyz); gl_Position=projectionMatrix*m; gl_PointSize=uLights<.02?0.:clamp(uRes.y*8./-m.z,3.,uRes.y*.16); }', 'void main(){ if(uLights<.02) discard; float r=length(gl_PointCoord-.5)*2.; float a=exp(-r*r*5.)*(1.-smoothstep(.75,1.,r)); O=vec4(vec3(1.,.62,.28)*a*.42*uLights,1.); }', { transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    o.frustumCulled = false; o.renderOrder = 6; o.userData.flat = true; city.S.add(o); near.push(o); }
  // hedges
  { const kinds = [0, 1, 2].map(i => { const p = arr(`S${i}.p`), g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(Float32Array.from(p, v => v / 250), 3)); g.setAttribute('col', new T.BufferAttribute(arr(`S${i}.c`), 3, true)); g.setIndex(new T.BufferAttribute(arr(`S${i}.i`), 1)); return g; }), M = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0);
    const leaf = city.mat('in vec3 col; out vec3 vw,vc,vm; void main(){ vec4 w=instanceMatrix*vec4(position,1.); vw=w.xyz; vc=col*col; vm=normalize(position+vec3(0.,.15,0.)); gl_Position=projectionMatrix*viewMatrix*w; }', 'in vec3 vw,vc,vm; void main(){ float d=distance(cameraPosition,vw); vec3 n=normalize(vm); vec3 a=vc*vec3(.62,.60,.50); O=vec4(finish(air(a*lightOn(n,.55+.45*n.y,shadow(vw,n)*.85)*1.35+a*vec3(1.,.66,.36)*1.1*uLights,d)),1.); }', { side: T.DoubleSide });
    kinds.forEach((g, i) => { const L = H.hedge.filter(h => h[4] === i), o = new T.InstancedMesh(g, leaf, L.length); L.forEach((h, k) => { M.compose(new T.Vector3(X + xx * h[0] + zx * h[1], 0, -(Y + xy * h[0] + zy * h[1])), q.setFromAxisAngle(up, h[2]), new T.Vector3(h[3], h[3], h[3])); o.setMatrixAt(k, M); }); o.frustumCulled = false; city.S.add(o); near.push(o); }); }
  // the flag, in the wind
  { const [fx, fh, fz] = H.flag, W = 8.4, D = 5.6, nx = 28, ny = 10, P = [], V = [], I = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { P.push(X + xx * fx + zx * fz, fh - .5 - j / ny * D, -(Y + xy * fx + zy * fz)); V.push(i / nx, j / ny); } for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; I.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1); }
    const dirv = `${(xx * .92 + zx * .39).toFixed(4)},0.,${(-(xy * .92 + zy * .39)).toFixed(4)}`, side = `${(zx * .92 - xx * .39).toFixed(4)},0.,${(-(zy * .92 - xy * .39)).toFixed(4)}`;
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(V, 2)); g.setIndex(I);
    const o = new T.Mesh(g, city.mat(`uniform float uTime; out vec3 vw; out vec2 vu; void main(){ vu=uv; float s=uv.x, w=sin(s*8.5-uTime*4.6+uv.y*1.3)*.52+sin(s*15.-uTime*7.1+uv.y*3.)*.16; vw=position+vec3(${dirv})*s*${W.toFixed(1)}*.93+vec3(${side})*w*s*1.25-vec3(0.,s*s*1.1,0.); gl_Position=projectionMatrix*viewMatrix*vec4(vw,1.); }`, `in vec3 vw; in vec2 vu; uniform sampler2D uFlag; void main(){ ${N} vec3 a=texture(uFlag,vu).rgb; a*=a; vec3 c=a*(lightOn(n,.9,1.)+uSunCol/3.14159*max(dot(-n,uSunDir),0.)*.35)+a*.16*uLights; O=vec4(finish(air(c,d)),1.); }`, { uniforms: U, side: T.DoubleSide }));
    o.frustumCulled = false; city.S.add(o); group.push(o); }
  city.treeMesh(H.plants.map(p => [p[0], p[1], p[2], p[3]]), false);

  // nothing of this is drawn from far across the city; the small things only from close by
  city.sights.push(p => { const d = p.distanceTo(mid); for (const m of group) m.visible = d < 6000; for (const m of near) m.visible = d < 520; });
  const hit = (x0, x1, y0, y1, z0, z1, id) => city.marks.push({ id, o: [X, Y], x: [xx, xy], z: [zx, zy], b: [x0, x1, y0, y1, z0, z1] });
  hit(-5.2, 5.2, 0, 24.5, -3, 3, 'arch'); for (const [a, b, c, e] of H.roofs) hit(a, b, 0, 5.6, c, e, 'canopy');
  H.posts.forEach(([x, w, z], i) => hit(x - w, x + w, 0, 4, z - 7.5, z + 4.6, i ? 'men' : 'women'));
}
// keeps the city's own trees off the pools, the way in and the view of the arch
export function clearing(x, y) {
  const dx = x + 1639.7, dy = y + 1019.3, l = Math.hypot(.9, .435), zx = .9 / l, zy = .435 / l, X = -zy * dx + zx * dy, Z = zx * dx + zy * dy;
  return (X > -44 && X < 27 && Z > -31 && Z < 40) || (X > -60 && X < 20 && Z > -45 && Z < -28);
}
// the map's own pieces of the arch and the two canopies, which this model stands in for
export const REPLACED = i => (i >= 32979 && i <= 33080) || i === 32915 || i === 33216 || i === 33218;
