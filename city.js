// The 3D city: Karrada, Jadriyah and the campus in the light of the film "The day we ran twice".
// Colours of the sky, the sun and the dust are the film's own values, blended by the height of the sun.
import * as T from './vendor/three.js';

export const BOX = { x0: -4300, x1: 3300, y0: -3100, y1: 3700 }, FAR = { x0: -5700, x1: 5700, y0: -5200, y1: 5200 };
const PI = Math.PI, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = n => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

// ------------------------------------------------------------------ light through the day
const ZS = [0, .06, .17, .34, .6, 1];
const LIGHT = [ // el: sun height in degrees
  { el: -16, k: .34, sky: [[.10, .062, .060], [.075, .052, .058], [.048, .040, .060], [.022, .028, .058], [.012, .019, .046], [.007, .013, .034]], sun: [0, 0, 0], ln: 1500, mx: .80, dust: [.018, .015, .021], glow: .40, expo: 1.75, noon: 0 },
  { el: -4, k: 1.9, sky: [[.34, .150, .105], [.235, .120, .115], [.115, .082, .120], [.042, .054, .110], [.018, .032, .082], [.010, .020, .056]], sun: [0, 0, 0], ln: 1300, mx: .75, dust: [.060, .046, .062], glow: .35, expo: 1.6, noon: 0 },
  { el: 3, k: 1.8, sky: [[.36, .150, .062], [.31, .128, .060], [.175, .098, .064], [.064, .058, .064], [.021, .029, .046], [.012, .016, .031]], sun: [1.6, .72, .30], ln: 1700, mx: .90, dust: [.142, .083, .056], glow: .38, expo: 1.4, noon: 0 },
  { el: 12, k: 1.95, sky: [[.42, .190, .085], [.36, .160, .080], [.21, .125, .085], [.085, .080, .090], [.032, .044, .070], [.018, .028, .050]], sun: [3.4, 1.9, 1.0], ln: 1900, mx: .90, dust: [.165, .105, .072], glow: .34, expo: 1.35, noon: .1 },
  { el: 30, k: 1.35, sky: [[.80, .60, .38], [.66, .53, .37], [.45, .43, .38], [.24, .30, .36], [.15, .21, .32], [.10, .16, .27]], sun: [4.3, 3.5, 2.45], ln: 3000, mx: .93, dust: [.42, .32, .21], glow: .16, expo: 1.05, noon: .8 },
  { el: 58, k: 1.15, sky: [[.95, .80, .58], [.80, .72, .58], [.52, .54, .52], [.375, .43, .475], [.27, .335, .42], [.13, .21, .34]], sun: [4.6, 4.28, 3.68], ln: 3600, mx: .94, dust: [.56, .455, .315], glow: .10, expo: .95, noon: 1 },
];
function irradiance(L) { // what a roof and a wall receive from that sky
  const up = [0, 0, 0], side = [0, 0, 0], n = 40;
  for (let i = 0; i < n; i++) { const z = (i + .5) / n; let k = 0; while (k < 4 && z > ZS[k + 1]) k++; const t = (z - ZS[k]) / (ZS[k + 1] - ZS[k]);
    for (let c = 0; c < 3; c++) { const v = lerp(L.sky[k][c], L.sky[k + 1][c], t) * L.k / n; up[c] += v * z * 2; side[c] += v * 2 * Math.sqrt(1 - z * z) / PI; } }
  return { up, side };
}
LIGHT.forEach(L => Object.assign(L, irradiance(L)));
function lightAt(el) {
  let i = 0; while (i < LIGHT.length - 2 && el > LIGHT[i + 1].el) i++; const a = LIGHT[i], b = LIGHT[i + 1], t = smooth(0, 1, (el - a.el) / (b.el - a.el));
  const m = (p, q) => Array.isArray(p) ? p.map((v, j) => m(v, q[j])) : lerp(p, q, t), o = {};
  for (const k of ['k', 'sky', 'sun', 'ln', 'mx', 'dust', 'glow', 'expo', 'noon', 'up', 'side']) o[k] = m(a[k], b[k]);
  return o;
}
export function sunFor(hour) { return { el: Math.sin(PI * (hour - 5.6) / 13.8) * 72, az: 90 + (hour - 6) * 15 }; }

// ------------------------------------------------------------------ shared shader code
const COMMON = `
precision highp float; precision highp int; precision highp sampler2DArray; precision highp sampler2DShadow;
uniform vec3 uSky[6]; uniform float uSkyK, uTime; uniform vec3 uSunDir, uSunCol, uUp, uSide, uDust; uniform float uLn, uMx, uGlow, uExpo, uNoon, uNight, uLights, uFogStart;
uniform vec2 uRes; uniform sampler2D uNoise; uniform float uRaw;
vec3 skyBase(float z){ z=clamp(z,0.,1.); vec3 c=mix(uSky[0],uSky[1],clamp(z/.06,0.,1.)); c=mix(c,uSky[2],clamp((z-.06)/.11,0.,1.)); c=mix(c,uSky[3],clamp((z-.17)/.17,0.,1.)); c=mix(c,uSky[4],clamp((z-.34)/.26,0.,1.)); c=mix(c,uSky[5],clamp((z-.6)/.4,0.,1.)); return c*uSkyK; }
vec3 dustCol(){ return uDust+(uSky[0]*.55+uSky[2]*.45)*uSkyK*uGlow; }
vec3 tone(vec3 x){ return clamp(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14),0.,1.); }
// the film's finish: lens falloff, filmic curve, contrast at noon, cool shadows, warm lights
vec3 finish(vec3 x){ if(uRaw>.5) return x; vec2 q=(gl_FragCoord.xy-.5*uRes)/(.5*uRes.x); float r2=dot(q,q); x*=(1.-.42*pow(min(r2,1.4),1.1))*uExpo;
  vec3 y=tone(max(x-.006,0.)*1.04); y=mix(y,y*y*(3.-2.*y),.45*uNoon); float l=dot(y,vec3(.2126,.7152,.0722)); y=l+(y-l)*mix(.80,1.03,uNoon); y*=mix(vec3(.978,1.004,1.04),vec3(1.),uNoon); float s=clamp(1.-l/.35,0.,1.);
  y+=s*vec3(-.004,.002,.012)+(1.-s)*vec3(.010,.002,-.014); y=pow(clamp(y,0.,1.),vec3(1./2.2)); float g=fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.,vec2(12.9898,78.233)))*43758.5453)-.5; return y+g*.018; }
vec3 air(vec3 c,float d){ float f=clamp(1.-exp(-max(d-uFogStart,0.)/uLn),0.,uMx); return c*(1.-f)+dustCol()*f; }
`;
const SHADOW = `
uniform sampler2DShadow uSh0, uSh1; uniform mat4 uSM0, uSM1; uniform float uShOn;
float tap(sampler2DShadow m, vec3 p, float r){ float s=0.; s+=texture(m,p+vec3(-r,-r*.4,0.)); s+=texture(m,p+vec3(r*.4,-r,0.)); s+=texture(m,p+vec3(r,r*.4,0.)); s+=texture(m,p+vec3(-r*.4,r,0.)); return s*.25; }
float shadow(vec3 w, vec3 n){ if(uShOn<.5) return 1.; vec3 p=(uSM0*vec4(w+n*.35,1.)).xyz; vec2 e=abs(p.xy-.5); if(max(e.x,e.y)<.49) return tap(uSh0,p-vec3(0.,0.,.0006),.0005);
  p=(uSM1*vec4(w+n*1.2,1.)).xyz; e=abs(p.xy-.5); float m=max(e.x,e.y); if(m<.5) return mix(tap(uSh1,p-vec3(0.,0.,.0012),.0004),1.,smoothstep(.42,.5,m)); return 1.; }
vec3 lightOn(vec3 n, float ao, float sh){ float up=n.y*.5+.5; vec3 amb=mix(uSide*.85,uUp,clamp(n.y,0.,1.)); vec3 bounce=(uSunCol*max(uSunDir.y,0.)/3.14159+uUp)*vec3(.30,.25,.18)*(1.-up)*1.5; return uSunCol/3.14159*max(dot(n,uSunDir),0.)*sh+(amb+bounce)*ao; }
`;
const MAPS = `
uniform sampler2D uMask, uZone, uHeat; uniform vec4 uBox; uniform vec4 uHeatBox; uniform float uMix, uSweep; uniform vec2 uSweepDir; uniform vec3 uLamp;
vec2 boxUv(vec3 w){ return vec2((w.x-uBox.x)/(uBox.y-uBox.x),(uBox.w+w.z)/(uBox.w-uBox.z)); }
vec3 lamp(float m,float h){ return uLamp*m*exp(-max(h,0.)/5.)*uLights; }
// colours of the simulation, laid over the picture like the heat in the film: dim the real colour, let the block glow
vec3 glowOver(vec3 lit, vec3 alb, vec3 col, float k){ float l=dot(alb,vec3(.3,.59,.11)), s=dot(lit,vec3(.3,.59,.11)); vec3 c=col*col; vec3 e=c*(s*mix(2.6,2.15,uNoon)+(.035+.55*l)*(1.-uNoon)*1.1+.03); return mix(lit,e,k); }
float front(vec3 w, out float edge){ float d=uSweep-dot(w.xz,uSweepDir); float a=clamp(d/40.,0.,1.); edge=a*clamp(1.-d/150.,0.,1.); return a; }
`;

export class City {
  constructor(canvas, o = {}) {
    this.mobile = !!o.mobile; this.still = !!o.still;
    const R = this.R = new T.WebGLRenderer({ canvas, antialias: !this.mobile, powerPreference: this.mobile ? 'default' : 'high-performance', alpha: false });
    R.outputColorSpace = T.LinearSRGBColorSpace; R.toneMapping = T.NoToneMapping; R.shadowMap.enabled = false; R.info.autoReset = false; R.autoClear = false;
    this.S = new T.Scene(); this.S.matrixWorldAutoUpdate = true; this.cam = new T.PerspectiveCamera(34, 1, 4, 30000);
    this.maxRatio = Math.min(devicePixelRatio || 1, this.mobile ? 1.25 : 1.5); this.ratio = this.maxRatio;
    const V3 = () => ({ value: new T.Vector3() }), F = v => ({ value: v });
    this.U = { uSky: { value: ZS.map(() => new T.Vector3()) }, uSkyK: F(1), uTime: F(0), uSunDir: V3(), uSunCol: V3(), uUp: V3(), uSide: V3(), uDust: V3(), uLn: F(3000), uMx: F(.9), uGlow: F(.1), uExpo: F(1), uNoon: F(1), uNight: F(0), uLights: F(0), uFogStart: F(90),
      uRes: { value: new T.Vector2(1, 1) }, uNoise: F(null), uRaw: F(0), uRefl: F(null), uReflOn: F(0), uSh0: F(null), uSh1: F(null), uSM0: { value: new T.Matrix4() }, uSM1: { value: new T.Matrix4() }, uShOn: F(this.mobile ? 0 : 1),
      uMask: F(null), uZone: F(null), uHeat: F(null), uBox: { value: new T.Vector4(BOX.x0, BOX.x1, BOX.y0, BOX.y1) }, uHeatBox: { value: new T.Vector4(0, 1, 0, 1) }, uMix: F(0), uSweep: F(1e6), uSweepDir: { value: new T.Vector2(-.75, .66) }, uLamp: { value: new T.Vector3(1.25, .70, .30) },
      uGround: F(null), uGroundFar: F(null), uWaterFar: F(null), uFarBox: { value: new T.Vector4(FAR.x0, FAR.x1, FAR.y0, FAR.y1) }, uWalls: F(null), uTrees: F(null), uRoofs: F(0), uRoofSweep: F(1e6), uGrow: F(0), uLit: F(.4), uSel: F(-1) };
    this.leaf = 1; this.mirror = !this.mobile; this.chunks = []; this.sights = []; this.marks = []; this.clear = null; this.shadowDirty = true; this.hour = 14; this.resize(innerWidth, innerHeight);
    if (!this.mobile) this.makeShadow();
  }
  mat(vs, fs, o = {}) { const { uniforms, ...p } = o; return new T.ShaderMaterial({ glslVersion: T.GLSL3, uniforms: { ...this.U, ...uniforms }, vertexShader: 'precision highp float; precision highp int;\n' + vs, fragmentShader: COMMON + SHADOW + MAPS + 'out vec4 O;\n' + fs, ...p }); }
  resize(w, h) { this.w = w; this.h = h; this.R.setPixelRatio(this.ratio); this.R.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.R.getDrawingBufferSize(this.U.uRes.value); }
  setRatio(r) { this.ratio = r; this.resize(this.w, this.h); }

  // ---------------------------------------------------------------- loading
  async textures(dir, tick = () => {}) {
    const img = async f => { const r = await fetch(dir + f); if (!r.ok) throw new Error(f); const b = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); tick(); return b; };
    const big = this.R.capabilities.maxTextureSize >= 4096 && !this.mobile;
    const [g, gf, wf, mask, noise, walls, lit, trees] = await Promise.all([big ? 'ground.webp' : 'ground_s.webp', 'ground_far.webp', 'water_far.webp', 'mask.webp', 'noise.webp', 'walls.webp', 'walls_lit.webp', 'trees.webp'].map(img));
    const an = Math.min(8, this.R.capabilities.getMaxAnisotropy());
    const tex = (b, rep, a = an) => { const t = new T.Texture(b); t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.wrapS = t.wrapT = rep ? T.RepeatWrapping : T.ClampToEdgeWrapping; t.anisotropy = a; t.flipY = false; t.premultiplyAlpha = false; t.needsUpdate = true; return t; };
    const U = this.U; U.uGround.value = tex(g); U.uGroundFar.value = tex(gf); U.uWaterFar.value = tex(wf); U.uMask.value = tex(mask, false, 2); U.uNoise.value = tex(noise, true, 4); U.uTrees.value = tex(trees, false, 1);
    // facades go into one stack of layers; alpha says which windows can be lit
    const w = this.mobile ? 512 : 1024, h = w / 2, n = 9, c = document.createElement('canvas'); c.width = w; c.height = h * n; const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(walls, 0, 0, w, h * n); const A = x.getImageData(0, 0, w, h * n).data; x.drawImage(lit, 0, 0, w, h * n); const L = x.getImageData(0, 0, w, h * n).data;
    const D = new Uint8Array(A.length); for (let i = 0; i < A.length; i += 4) { D[i] = A[i]; D[i + 1] = A[i + 1]; D[i + 2] = A[i + 2]; D[i + 3] = Math.max(L[i], L[i + 1], L[i + 2]); }
    const t = new T.DataArrayTexture(D, w, h, n); t.format = T.RGBAFormat; t.wrapS = t.wrapT = T.RepeatWrapping; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.anisotropy = an; t.needsUpdate = true; U.uWalls.value = t;
    // the mask is also read here, to keep trees out of the river and to find where roads cross it
    const mw = 1024, mh = 916; c.width = mw; c.height = mh; x.drawImage(mask, 0, 0, mw, mh); this.wet = { w: mw, h: mh, d: x.getImageData(0, 0, mw, mh).data };
  }
  isWet(x, y) { const m = this.wet, i = ((x - BOX.x0) / (BOX.x1 - BOX.x0) * m.w) | 0, j = ((BOX.y1 - y) / (BOX.y1 - BOX.y0) * m.h) | 0; return i >= 0 && j >= 0 && i < m.w && j < m.h && m.d[(j * m.w + i) * 4] > 128; }

  foot(x, y) { const m = this.wet, i = ((x - BOX.x0) / (BOX.x1 - BOX.x0) * m.w) | 0, j = ((BOX.y1 - y) / (BOX.y1 - BOX.y0) * m.h) | 0; if (i < 0 || j < 0 || i >= m.w || j >= m.h) return [150, 0]; const k = (j * m.w + i) * 4; return [Math.pow(m.d[k + 1] / 255, 1.6) * .72 * 255 | 0, m.d[k + 2]]; }

  // ---------------------------------------------------------------- ground and sky
  sky() {
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const m = this.mat('uniform mat4 uInv; out vec3 vd; void main(){ gl_Position=vec4(position.xy,1.,1.); vec4 p=uInv*vec4(position.xy,1.,1.); vd=p.xyz/p.w; }',
      `in vec3 vd; void main(){ vec3 d=normalize(vd); float z=d.y; vec3 c=skyBase(z);
        if(z>.004){ vec2 q=d.xz/(z+.14); vec3 a=texture(uNoise,q*.055+vec2(uTime*.00035,0.)).rgb, b=texture(uNoise,q*vec2(.11,.30)+vec2(.3,uTime*.0005)).rgb; float f=smoothstep(.50,.80,a.b*.62+b.r*.42)*smoothstep(.01,.16,z); vec3 cl=mix(mix(vec3(.31,.17,.13),vec3(.165,.09,.105),uNight),vec3(.86,.80,.70),uNoon)*uSkyK; c=mix(c,cl,f*mix(.65,.30,uNoon)*(1.-.75*uNight)); }
        float s=max(dot(d,uSunDir),0.); c+=uSunCol*(pow(s,900.)*2.+pow(s,60.)*.10+pow(s,7.)*.035)*step(-.02,uSunDir.y);
        float haze=mix(.20,.35,uNoon)*exp(-z*3.)*(1.-uNight*.5); haze+=(1.-haze)*.9*exp(-max(z,0.)*34.); O=vec4(finish(mix(c,dustCol(),haze)),1.); }`, { uniforms: { uInv: { value: this.inv = new T.Matrix4() } }, depthWrite: false, depthTest: true });
    m.depthFunc = T.LessEqualDepth; const o = new T.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 10; this.S.add(o);
  }
  groundMat(road) {
    return this.mat(`in vec2 ruv; in float cls; out vec3 vw; out vec2 vr; flat out float vc; void main(){ vec4 w=modelMatrix*vec4(position,1.); vw=w.xyz; ${road ? 'vr=ruv; vc=cls;' : 'vr=vec2(0.); vc=0.;'} gl_Position=projectionMatrix*viewMatrix*w; }`,
      `in vec3 vw; in vec2 vr; flat in float vc; uniform sampler2D uGround,uGroundFar,uWaterFar,uRefl; uniform float uReflOn; uniform vec4 uFarBox;
      vec3 lin(vec3 c){ return c*c*(c*.305306+.682171)+c*.012523; }
      void main(){ vec2 u=boxUv(vw); u.y=1.-(uBox.w+vw.z)/(uBox.w-uBox.z)*1.; u=vec2((vw.x-uBox.x)/(uBox.y-uBox.x),(uBox.w+vw.z)/(uBox.w-uBox.z)); float d=distance(cameraPosition,vw);
        vec2 e=min(u,1.-u); float in_=smoothstep(0.,.012,min(e.x,e.y)); vec2 uf=vec2((vw.x-uFarBox.x)/(uFarBox.y-uFarBox.x),(uFarBox.w+vw.z)/(uFarBox.w-uFarBox.z)); vec2 ef=min(uf,1.-uf); float inF=smoothstep(0.,.05,min(ef.x,ef.y));
        vec3 far=mix(vec3(.32,.26,.18),lin(texture(uGroundFar,uf).rgb),inF); vec3 m=in_>0.?texture(uMask,u).rgb:vec3(0.,1.,0.); float wat=mix(texture(uWaterFar,uf).r*inF,m.r,in_); float ao=mix(1.,m.g,in_), lp=m.b*in_;
        vec3 n1=texture(uNoise,vw.xz*.021).rgb, n2=texture(uNoise,vw.xz*.13).rgb; vec3 a;
        ${road ? `
        float w=vr.y, k=abs(vr.x); a=mix(vec3(.125,.108,.092),mix(vec3(.088,.080,.072),vec3(.072,.066,.062),step(1.5,vc)),step(.5,vc)); a*=.70+.6*n1.g; a=mix(a,vec3(.27,.235,.19),smoothstep(.80,.97,k)*.75);
        float hw=vc<.5?2.75:vc<1.5?4.25:vc<2.5?1.25:vc<3.5?3.5:3.8; float x=k*hw; float ln=0., px=fwidth(vr.x)*hw; if(vc>2.5&&vc<3.5) ln+=1.-smoothstep(.07,.07+px,abs(x-3.2)); else if(vc>.5&&(vc<1.5||vc>3.5)) ln+=(1.-smoothstep(.09,.09+px,x))*step(.45,fract(w/8.));
        if(vc>3.5){ vec2 t=vec2(abs(abs(vr.x*hw)-1.9),mod(w,26.)-6.); float ar=(1.-smoothstep(.08,.08+px,t.x))*step(0.,t.y)*step(t.y,2.6); ar=max(ar,(1.-smoothstep(0.,px,t.x-.5*(4.6-t.y)/2.))*step(2.6,t.y)*step(t.y,4.6)); ln=max(ln,ar*1.5); } // arrows, pointing out
        if(vc>1.5&&vc<2.5){ a=vec3(.34,.29,.22)*(.72+.56*n1.g); vec2 j=abs(fract(vec2(vr.x*1.04,w/1.2))-.5); a*=1.-.35*smoothstep(.46,.5,max(j.x,j.y))*smoothstep(80.,25.,d); } a=mix(a,vec3(.50,.47,.40),clamp(ln,0.,1.)*.42*smoothstep(520.,120.,d));
        float fade=1.-smoothstep(1500.,2600.,d); if(fade<=.01||wat>.6) discard; wat=0.;` : `a=mix(far,lin(texture(uGround,u).rgb),in_); a*=mix(1.,.62+.76*n1.r,.75); a*=mix(1.,.70+.6*n2.g,smoothstep(900.,60.,d)*.8); float fade=1.;`}
        float sh=shadow(vw,vec3(0.,1.,0.)); vec3 c=a*lightOn(vec3(0.,1.,0.),ao,sh)+a*lamp(lp,0.);
        float edge, fr=front(vw,edge); vec4 hz=texture(uHeat,vec2((vw.x-uHeatBox.x)/(uHeatBox.y-uHeatBox.x),(-vw.z-uHeatBox.z)/(uHeatBox.w-uHeatBox.z))); float hk=hz.a*uMix*fr*.55*mix(.12,1.,smoothstep(140.,620.,cameraPosition.y)); c=glowOver(c,a,hz.rgb,hk); c+=vec3(1.,.55,.22)*edge*edge*uMix*hz.a*.55;
        if(wat>.01){ vec3 v=normalize(cameraPosition-vw); float dd=smoothstep(2600.,200.,d); vec2 f=vec2(uTime*.012,-uTime*.006); vec2 r=(texture(uNoise,vw.xz*vec2(.035,.050)+f).gb-.5)*.34*smoothstep(1100.,100.,d)+(texture(uNoise,vw.zx*.0045-f*.3).gr-.5)*.35+(texture(uNoise,vw.xz*.16-f*2.).gb-.5)*.6*dd*dd*dd; vec3 n=normalize(vec3(r.x*.11,1.,r.y*.11));
          vec3 R=reflect(-v,n); R.y=abs(R.y); float F=.016+.98*pow(1.-max(dot(n,v),0.),5.); F=min(F,.62); vec3 rf=mix(skyBase(R.y*.92+.05),dustCol(),.22); if(uReflOn>.01){ vec2 q=gl_FragCoord.xy/uRes; q.y=1.-q.y; q+=n.xz*vec2(.30,.75)*(.35+60./(d+60.)); rf=mix(rf,(textureLod(uRefl,q,.6).rgb+textureLod(uRefl,q+vec2(0.,.012),1.6).rgb+textureLod(uRefl,q-vec2(0.,.012),1.6).rgb)/3.,uReflOn); } float bank=mix(smoothstep(.55,.97,ao),1.,clamp(R.y*3.,0.,1.));
          vec3 H=normalize(v+uSunDir); float nh=max(dot(n,H),0.); float gl=pow(nh,mix(260.,90.,uNoon))*mix(3.5,2.2,uNoon); vec3 body=mix(vec3(.022,.026,.020),vec3(.031,.043,.031),uNoon); vec3 wc=body*lightOn(vec3(0.,1.,0.),1.,mix(sh,1.,.4))+rf*F*mix(mix(.35,1.,uReflOn),mix(1.,.80,uNoon),bank)+uSunCol*gl*F*.9*sh; wc+=uLamp*uLights*.05*lp; c=mix(c,wc,smoothstep(.35,.65,wat)); }
        float off=length(max(abs(vw.xz)-vec2(4700.,4300.),0.)); // past the edge of the map the land goes into the dust
        O=vec4(finish(mix(air(c,d),dustCol(),smoothstep(0.,1700.,off))),fade); }`, { side: T.DoubleSide, transparent: road, polygonOffset: road, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });
  }
  ground() {
    const e = [-30000, -9000]; for (let v = -5000; v <= 5000; v += 500) e.push(v); e.push(9000, 30000); // small squares under the city: on one huge one the depth is too coarse for thin things lying on it
    const g = new T.PlaneGeometry(1, 1, e.length - 1, e.length - 1), gp = g.attributes.position; for (let i = 0; i < gp.count; i++) gp.setXY(i, e[i % e.length], -e[i / e.length | 0]); g.rotateX(-PI / 2); const m = new T.Mesh(g, this.groundMat(false)); m.renderOrder = 2; m.frustumCulled = false; m.userData.flat = true; this.S.add(m);
  }
  roads(list) {
    const P = [], UV = [], C = [], I = [], W = [2.75, 4.25, 1.25, 3.5, 3.8]; this.main = [];     // side street, street, footpath, a road closed to cars, the cars' road at the university gate
    const sorted = [...list].sort((a, b) => a[0] - b[0]);
    for (const r of sorted) {
      const p = []; for (let i = 1; i < r.length - 1; i += 2) { const n = p.length; if (n && Math.hypot(r[i] - p[n - 1][0], r[i + 1] - p[n - 1][1]) < .5) continue; p.push([r[i], r[i + 1]]); } if (p.length < 2) continue;
      if (r[0] === 1 || r[0] > 3) this.main.push({ c: r[0], p }); if (r[0] > 4) continue;
      const w = W[r[0]], y = r[0] === 2 ? .14 : .12 + Math.min(r[0], 1) * .05; let s = 0; const b = P.length / 3;
      for (let i = 0; i < p.length; i++) {
        const a = p[Math.max(0, i - 1)], q = p[Math.min(p.length - 1, i + 1)], h = p[i]; let ux = h[0] - a[0], uy = h[1] - a[1], vx = q[0] - h[0], vy = q[1] - h[1]; let l = Math.hypot(ux, uy); if (i) { ux /= l; uy /= l; s += l; } l = Math.hypot(vx, vy) || 1; vx /= l; vy /= l; if (!i) { ux = vx; uy = vy; } if (i === p.length - 1) { vx = ux; vy = uy; }
        let nx = -(uy + vy), ny = ux + vx; l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; const k = w / Math.max(.45, nx * -uy + ny * ux), e = r[0] === 4 ? 0 : i === 0 ? -1 : i === p.length - 1 ? 1 : 0; const ex = e * vx * w * .6, ey = e * vy * w * .6;
        for (const sd of [-1, 1]) { P.push(h[0] + nx * k * sd + ex, y, -(h[1] + ny * k * sd + ey)); UV.push(sd, s); C.push(r[0]); }
        if (i) { const t = b + i * 2; I.push(t - 2, t - 1, t, t - 1, t + 1, t); }
      }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('ruv', new T.Float32BufferAttribute(UV, 2)); g.setAttribute('cls', new T.Float32BufferAttribute(C, 1)); g.setIndex(new T.BufferAttribute(new Uint32Array(I), 1));
    const m = new T.Mesh(g, this.groundMat(true)); m.renderOrder = 3; m.frustumCulled = false; m.userData.flat = true; this.S.add(m);
  }

  // ---------------------------------------------------------------- buildings
  buildingMat() {
    return this.mWall ||= this.mat(`in vec4 nrm, tint, info; in vec2 uvm; in float bid; out vec3 vw, vn; out vec2 vu; out vec4 vt; out float vao; out vec2 vm; flat out vec3 vi; flat out float vb;
      void main(){ vec4 w=modelMatrix*vec4(position,1.); vw=w.xyz; vn=nrm.xyz; vu=uvm; vt=tint; vi=floor(info.xyz*255.+.5); vb=bid; vm=vec2(info.w,nrm.w); vao=mix(info.w,1.,smoothstep(0.,16.,w.y)); gl_Position=projectionMatrix*viewMatrix*w; }`,
      `in vec3 vw, vn; in vec2 vu; in vec4 vt; in float vao; in vec2 vm; flat in vec3 vi; flat in float vb; uniform sampler2DArray uWalls; uniform float uRoofs,uRoofSweep,uLit,uSel;
      vec3 lin(vec3 c){ return c*c*(c*.305306+.682171)+c*.012523; } float h1(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
      void main(){ vec3 n=vn; float d=distance(cameraPosition,vw); if(!gl_FrontFacing&&n.y<.5) n=-n; vec3 a; float lit=0.; vec3 lc=vec3(1.,.62,.30); vec3 nz=texture(uNoise,(n.y>.5?vw.xz:vec2(vw.x+vw.z,vw.y*.35))*.031).rgb;
        if(n.y>.5||!gl_FrontFacing){ a=vec3(.34,.29,.225)*vt.rgb*1.4167; a*=mix(vec3(.56,.53,.49),vec3(1.25,1.22,1.18),smoothstep(.28,.72,nz.g*.6+nz.r*.4)); float wh=smoothstep(0.,.02,uRoofs-vt.a)*step(.5,n.y+.0)*clamp((uRoofSweep-dot(vw.xz,uSweepDir))/12.,0.,1.); a=mix(a,vec3(.80,.79,.74)*(.80+.25*nz.g),wh); }
        else { vec2 gx=dFdx(vu), gy=dFdy(vu); float g=step(vu.y,3.5), L=g>.5?vi.y:vi.x; vec2 t=g>.5?vec2(vu.x/32.,1.-vu.y/3.5):vec2(vu.x/16.,1.-(vu.y-3.5)/12.8); vec2 k=g>.5?vec2(1./32.,1./3.5):vec2(1./16.,1./12.8); vec4 q=textureGrad(uWalls,vec3(t,L),gx*k,gy*k);
          a=lin(q.rgb)*vt.rgb*1.4167; a*=mix(vec3(.74),vec3(1.12),nz.r); vec2 cell=floor(vec2(vu.x/(g>.5?3.8:4.),vu.y/3.2)); float r=h1(cell+vb*.37); float on=smoothstep(1.,.93,r/max(uLit*(g>.5?1.9:1.),.001)); float mean=smoothstep(500.,1600.,d); lit=q.a*mix(on,min(uLit*1.1,1.),mean)*(g>.5?1.5:1.); lc=mix(mix(vec3(1.,.50,.20),vec3(1.,.74,.44),fract(r*7.3)),vec3(.72,.86,1.),step(.86,fract(r*13.7))); }
        float ao=vao; if(n.y>.5) ao=.96; float sh=shadow(vw,n); vec3 li=lightOn(n,ao,sh); vec3 c=a*li+a*lamp(vm.y,vw.y)*(n.y>.5?0.:1.);
        float z=vi.z; float edge, fr=front(vw,edge); if(z<254.5){ vec3 zc=texelFetch(uZone,ivec2(int(z),0),0).rgb; float k=uMix*fr; c=glowOver(c,a,zc,k*.82); c+=vec3(1.,.60,.28)*edge*uMix*.55; }
        c+=lc*lit*uLights*1.15*(1.-.35*uMix); if(abs(vb-uSel)<.5) c=mix(c,vec3(1.,.80,.30)*(.35+.9*dot(a*li,vec3(.4))+.25),.72);
        O=vec4(finish(air(c,d)),1.); }`, { side: T.DoubleSide });
  }
  // one block of the city: walls, parapets and roofs in a single mesh
  chunk(list) {
    const P = [], N = [], TI = [], IN = [], UV = [], B = [], I = [], spans = [], roofs = [];
    for (const [b, gi, zone] of list) {
      const h0 = b[0], base = b[1], cat = b[2]; if (h0 <= base || cat === 3) continue;
      let p = []; for (let i = 3; i < b.length; i += 2) { const n = p.length; if (n && Math.hypot(p[n - 1][0] - b[i], p[n - 1][1] - b[i + 1]) < .3) continue; p.push([b[i], b[i + 1]]); }
      if (p.length > 2 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < .3) p.pop(); if (p.length < 3) continue;
      for (let ch = true, tol = cat === 4 ? .9 : .45; ch && p.length > 4;) { ch = false; for (let i = 0; i < p.length && p.length > 4; i++) { const a = p[(i + p.length - 1) % p.length], q = p[(i + 1) % p.length], L = Math.hypot(q[0] - a[0], q[1] - a[1]); if (L && Math.abs((q[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (q[1] - a[1])) / L < tol) { p.splice(i, 1); ch = true; } } }
      let A = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; A += p[i][0] * q[1] - q[0] * p[i][1]; } A /= 2; if (A < 0) { p.reverse(); A = -A; } if (A < 6 || (h0 > 45 && A < 160)) continue;
      const r = k => hash(gi * 1.31 + k * 7.7), k = .78 + .34 * r(1), tc = [k * (.97 + .08 * r(2)), k, k * (.93 + .09 * r(3))].map(v => clamp(v * 180, 0, 255)), kr = .72 + .58 * r(4), tr = [kr * (.96 + .1 * r(5)), kr, kr * (.90 + .12 * r(6))].map(v => clamp(v * 180, 0, 255)), rw = r(7) * 255;
      const small = A < 40 || h0 - base < 3.4, par = cat === 5 || small ? .15 : .7 + .5 * r(8), top = h0 + par, wall = cat === 2 || cat === 5 ? [1, 3, 5][r(9) * 3 | 0] : r(9) * 6 | 0, shop = (cat === 1 || cat === 4) && (A > 260 ? r(10) < .35 : r(10) < .16) ? 6 + (r(11) * 2 | 0) : 8, z = zone >= 0 ? zone : 255, v0 = (r(12) * 4 | 0) * 3.2;
      let u = r(13) * 32; const s0 = I.length;
      for (let i = 0; i < p.length; i++) { const a = p[i], q = p[(i + 1) % p.length], L = Math.hypot(q[0] - a[0], q[1] - a[1]), nx = (q[1] - a[1]) / L, ny = -(q[0] - a[0]) / L, v = P.length / 3, foot = this.foot((a[0] + q[0]) / 2 + nx * 3.5, (a[1] + q[1]) / 2 + ny * 3.5), gf = base > .5 ? 3.51 : 0;
        for (const [e, y, uu] of [[a, base, u], [q, base, u + L], [q, top, u + L], [a, top, u]]) { P.push(e[0], y, -e[1]); N.push(nx * 127, 0, -ny * 127, foot[1] >> 1); TI.push(tc[0], tc[1], tc[2], rw); IN.push(wall, shop, z, foot[0]); UV.push(uu, y - base + gf); B.push(gi); }
        I.push(v, v + 1, v + 2, v, v + 2, v + 3); u += L; }
      let tri = []; try { tri = T.ShapeUtils.triangulateShape(p.map(q => new T.Vector2(q[0], q[1])), []); } catch (e) {}
      const v = P.length / 3; for (const q of p) { P.push(q[0], h0, -q[1]); N.push(0, 127, 0, 0); TI.push(tr[0], tr[1], tr[2], rw); IN.push(wall, shop, z, 255); UV.push(0, 0); B.push(gi); }
      for (const t of tri) I.push(v + t[0], v + t[1], v + t[2]);
      spans.push([gi, s0, I.length - s0]); if (!small && A > 30 && cat !== 5) roofs.push([p, h0, A, gi]);
    }
    if (!P.length) return;
    const g = new T.BufferGeometry(), set = (n, a, s, norm) => g.setAttribute(n, new T.BufferAttribute(a, s, norm));
    set('position', new Float32Array(P), 3); set('nrm', new Int8Array(N), 4, true); set('tint', new Uint8Array(TI), 4, true); set('info', new Uint8Array(IN), 4, true); set('uvm', new Float32Array(UV), 2); set('bid', new Float32Array(B), 1); g.setIndex(new T.BufferAttribute(new Uint32Array(I), 1)); g.computeBoundingSphere(); g.computeBoundingBox();
    const m = new T.Mesh(g, this.buildingMat()); m.renderOrder = 0; m.matrixAutoUpdate = false; m.userData.far = true; this.S.add(m); this.chunks.push({ me: m, spans, roofs, c: g.boundingSphere.center.clone(), r: g.boundingSphere.radius, junk: null }); this.shadowDirty = true;
  }
  // stair rooms, water tanks and coolers, set out only on the roofs the camera comes close to
  clutter(ch) {
    if (!this.junkGeo) {
      const box = (w, h, d, y, c) => { const g = new T.BoxGeometry(w, h, d).toNonIndexed(); g.translate(0, y + h / 2, 0); return [g, c]; }, cyl = (r, h, y, c) => { const g = new T.CylinderGeometry(r, r, h, 9).toNonIndexed(); g.translate(0, y + h / 2, 0); return [g, c]; };
      const join = L => { const P = [], N = [], C = []; for (const [g, c] of L) { P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) C.push(...c); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('col', new T.Float32BufferAttribute(C, 3)); return g; };
      this.junkGeo = [join([box(3, 2.5, 2.6, 0, [.50, .42, .30]), box(3.4, .12, 3, 2.5, [.30, .25, .19]), box(.9, 1.9, .04, 0, [.10, .08, .07])]), join([cyl(.55, 1.15, .5, [.44, .43, .41]), box(1, .08, 1, .42, [.1, .09, .08])]), join([cyl(.55, 1.15, .5, [.05, .12, .24]), box(1, .08, 1, .42, [.1, .09, .08])]), join([box(.9, .85, .8, .1, [.50, .46, .36])]), join([box(3.2, 1.3, .24, 0, [.42, .30, .20])])];
      this.junkMat = this.instMat();
    }
    const L = [[], [], [], [], []];
    for (const [p, h, A, gi] of ch.roofs) {
      let k = 0; const r = () => hash(gi * 3.7 + (k++) * 1.93); const lo = [1e9, 1e9], hi = [-1e9, -1e9]; for (const q of p) for (const c of [0, 1]) { lo[c] = Math.min(lo[c], q[c]); hi[c] = Math.max(hi[c], q[c]); }
      const e = Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]), inside = (x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
      const spot = m => { for (let i = 0; i < 7; i++) { const x = lerp(lo[0], hi[0], r()), y = lerp(lo[1], hi[1], r()); if (inside(x + m, y) && inside(x - m, y) && inside(x, y + m) && inside(x, y - m)) return [x, y]; } };
      const put = (t, m) => { const s = spot(m); if (s) L[t].push([s[0], h, s[1], e, .85 + .3 * r()]); }; if (A > 60) put(0, 1.9);
      const n = Math.min(5, 1 + (A / 110 | 0)); for (let i = 0; i < n; i++) { const t = r(); put(t < .36 ? 1 : t < .46 ? 2 : t < .82 ? 3 : 4, 1); }
    }
    const G = new T.Group(); L.forEach((l, i) => { if (!l.length) return; const m = this.instances(this.junkGeo[i], this.junkMat, l); G.add(m); }); this.S.add(G); ch.junk = G;
  }
  instMat() { return this.mat(`in vec3 col; out vec3 vw, vn, vc; void main(){ vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vw=w.xyz; vn=normalize(mat3(instanceMatrix)*normal); vc=col; ${'\n#ifdef USE_INSTANCING_COLOR\n vc=mix(col,instanceColor,step(.9,col.r+col.g+col.b)*step(col.r,1.));\n#endif\n'} gl_Position=projectionMatrix*viewMatrix*w; }`,
    `in vec3 vw, vn, vc; void main(){ vec3 n=normalize(vn); float d=distance(cameraPosition,vw); vec3 c=vc*lightOn(n,.9,shadow(vw,n)); O=vec4(finish(air(c,d)),1.); }`, { side: T.DoubleSide }); }
  instances(g, m, l) { const o = new T.InstancedMesh(g, m, l.length), D = new T.Object3D(); l.forEach((q, i) => { D.position.set(q[0], q[1], -q[2]); D.rotation.y = q[3]; D.scale.setScalar(q[4]); D.updateMatrix(); o.setMatrixAt(i, D.matrix); }); o.computeBoundingSphere(); return o; }

  // ---------------------------------------------------------------- trees: cards that turn to the camera and pick the photo nearest its height
  // sorted into blocks; each block is shuffled, so drawing only the first part of it thins the planting evenly with distance
  treeMesh(list, grow) {
    const cells = new Map(), out = []; list.forEach((t, i) => { const k = Math.floor(t[0] / 700) + ',' + Math.floor(t[1] / 700); (cells.get(k) || cells.set(k, []).get(k)).push([hash(i * 5.3), t]); });
    for (const l of cells.values()) { l.sort((a, b) => a[0] - b[0]); out.push(this.treeCell(l.map(q => q[1]), grow)); } (this.wood ||= []).push(...out); return out;
  }
  treeCell(list, grow) {
    const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const n = list.length, A = new Float32Array(n * 4), B = new Float32Array(n * 2);
    list.forEach((t, i) => { A.set([t[0], -t[1], t[2], t[3]], i * 4); B.set([hash(i * 1.7 + 3), hash(i * 2.9 + 1)], i * 2); }); g.setAttribute('a', new T.InstancedBufferAttribute(A, 4)); g.setAttribute('b', new T.InstancedBufferAttribute(B, 2)); g.instanceCount = n;
    const vs = shadowPass => `in vec4 a; in vec2 b; uniform float uGrow; uniform vec2 uSweepDir; uniform sampler2D uMask; uniform vec4 uBox; uniform float uTime; out vec3 vw; out vec2 vq; flat out vec4 vk; out float vf, vm; out vec2 vl; float uFar(float d){ return clamp(sqrt(max(d-500.,1.)/900.),1.,1.55); } const float SZ[7]=float[7](1.04,1.04,1.04,1.04,1.54,1.217,1.376);
      void main(){ float h=a.z; ${grow ? 'float gr=clamp((uGrow-dot(a.xy,uSweepDir))/110.,0.,1.); h*=gr*gr*(3.-2.*gr)+1e-4;' : ''} int kind=int(a.w); float s=SZ[kind]*h*uFar(distance(cameraPosition,vec3(a.x,0.,a.y))); vec3 c=vec3(a.x,0.,a.y); ${shadowPass ? 'vec3 to=vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]);' : 'vec3 to=normalize(cameraPosition-(c+vec3(0.,h*.5,0.)));'}
        float el=degrees(asin(clamp(to.y,0.,.9999))); vec3 rt=normalize(vec3(to.z,0.,-to.x)+vec3(1e-5,0.,0.)); vec3 up=cross(to,rt); float e=el<28.?(el-6.)/22.:el<52.?1.+(el-28.)/24.:2.+(el-52.)/28.; e=clamp(e,0.,2.999); float wd=(kind<4?1.:1.25)*(.95+.3*b.x);
        vec2 q=position.xy-vec2(0.,.5); vec3 w=c+vec3(0.,h*.5,0.)+rt*q.x*s*wd+up*q.y*s; float sway=q.y>0.?q.y*q.y*h*.018*sin(uTime*1.4+a.x*.13+a.y*.09):0.; w+=rt*sway; vw=w; vq=vec2(b.y>.5?.5+q.x:.5-q.x,.5-q.y); vk=vec4(float(kind),floor(e),.72+.55*b.x,b.y); vf=e-floor(e); vl=q; vec2 u=vec2((a.x-uBox.x)/(uBox.y-uBox.x),(uBox.w+a.y)/(uBox.w-uBox.z)); vm=textureLod(uMask,u,0.).b; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
    const pic = `uniform sampler2D uTrees; in vec3 vw; in vec2 vq, vl; flat in vec4 vk; in float vf, vm; vec4 pic(){ vec2 s=vec2(1./7.,.25); vec2 q=clamp(vq,.01,.99); vec2 u=(vec2(vk.x,vk.y)+q)*s; vec2 gx=dFdx(vq)*s, gy=dFdy(vq)*s; vec4 a=textureGrad(uTrees,u,gx,gy), b=textureGrad(uTrees,u+vec2(0.,.25),gx,gy); return mix(a,b,vf); }`;
    const M = this.treeMats ||= {}, m = M[grow ? 1 : 0] ||= this.mat(vs(false), pic + `void main(){ vec4 t=pic(); float d=distance(cameraPosition,vw); float cut=mix(.42,.22,smoothstep(150.,1100.,d)); if(t.a<cut) discard; vec3 a=t.rgb*t.rgb*vk.z*mix(vec3(1.02,.92,.80),vec3(.84,.90,.88),vk.w); a=mix(vec3(dot(a,vec3(.3,.59,.11))),a,.82)*.80; vec3 to=normalize(cameraPosition-vw); vec3 rt=normalize(vec3(to.z,0.,-to.x)+vec3(1e-5,0.,0.)); vec3 up=cross(to,rt); float R=.5; vec3 n=normalize(rt*vl.x*2.2+up*(vl.y*1.6+.15)+to*.55+vec3(0.,.25,0.)); float wrap=max(dot(n,uSunDir)*.62+.38,0.); float sh=shadow(vw+uSunDir*2.,vec3(0.)); float ao=mix(.55,1.,smoothstep(-.3,.45,vl.y));
        vec3 c=a*(uSunCol/3.14159*wrap*mix(.40,1.,sh)+mix(uSide*.7,uUp,.55)*ao*1.1)+a*lamp(vm,vw.y)*.8; float bk=pow(max(dot(-to,uSunDir),0.),4.); c+=a*uSunCol*bk*.35; O=vec4(finish(air(c,d)),1.); }`, { side: T.DoubleSide });
    const o = new T.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 1; this.S.add(o);
    if (this.SS) { const s = new T.Mesh(g, M[grow ? 's1' : 's0'] ||= new T.ShaderMaterial({ glslVersion: T.GLSL3, uniforms: this.U, side: T.DoubleSide, vertexShader: 'precision highp float;' + vs(true), fragmentShader: 'precision highp float; out vec4 O;' + pic + 'void main(){ if(pic().a<.4) discard; O=vec4(1.); }' })); s.frustumCulled = false; this.SS.add(s); o.userData.s = s; }
    const lo = [1e9, 1e9], hi = [-1e9, -1e9]; for (const t of list) for (const c of [0, 1]) { lo[c] = Math.min(lo[c], t[c]); hi[c] = Math.max(hi[c], t[c]); } o.userData.c = new T.Vector3((lo[0] + hi[0]) / 2, 5, -(lo[1] + hi[1]) / 2); o.userData.r = Math.hypot(hi[0] - lo[0], hi[1] - lo[1]) / 2 + 14; o.userData.n = n; o.userData.on = true; return o;
  }
  trees(list) { const L = []; list.forEach((t, i) => { if (this.isWet(t[0], t[1]) || (this.clear && this.clear(t[0], t[1]))) return; const h = clamp((t[2] >= 30 ? 7 + i % 5 : t[2]) || 8, 4.5, 14), k = hash(i * 1.13) * 10 | 0; if (this.mobile && i % 2) return; L.push([t[0] + (hash(i) - .5) * 5, t[1] + (hash(i + .5) - .5) * 5, h * (k < 4 ? 1.05 : .9), k < 4 ? k : 4 + k % 3]); }); this.treeMesh(L, false); }
  streetTrees(ok) { // the planting that switches on with "Plant trees and grass"
    const L = []; let i = 0; for (const [c, p] of ok) { const w = [4.2, 6.4, 9.6][c]; for (let j = 1; j < p.length; j++) { const a = p[j - 1], b = p[j], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 8) continue; const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l; for (let s = 6; s < l - 4; s += c ? 13 : 19) for (const sd of [-1, 1]) { i++; if (hash(i * 1.9) > .8) continue; const x = a[0] + ux * s - uy * sd * w, y = a[1] + uy * s + ux * sd * w; if (this.isWet(x, y) || (this.clear && this.clear(x, y)) || (this.mobile && i % 3)) continue; const k = hash(i * 3.1) * 4 | 0; L.push([x, y, 6.5 + 4.5 * hash(i * 2.3), k === 3 ? 1 : 4 + k]); } } }
    this.fresh = this.treeMesh(L, true); this.setFresh(false); return L.length;
  }
  setFresh(v) { if (!this.fresh) return; for (const o of this.fresh) o.userData.on = v; this.shadowDirty = true; }

  async plants(url) { const a = new Int16Array(await (await fetch(url)).arrayBuffer()), L = []; for (let i = 0; i < a.length; i += 4) if ((!this.mobile || i % 12 === 0) && !(this.clear && this.clear(a[i], a[i + 1]))) L.push([a[i], a[i + 1], a[i + 2] / 10, a[i + 3]]); this.treeMesh(L, false); }

  // ---------------------------------------------------------------- bridges: wherever a main road crosses the river it gets a deck, beams and piers
  bridges() {
    this.decks = new Map(); const key = (x, y) => (Math.round(x / 4) + 5000) * 10000 + Math.round(y / 4) + 5000, B = { P: [], C: [] };
    const quad = (a, b, c, d, col) => { for (const v of [a, b, c, a, c, d]) { B.P.push(v[0], v[2], -v[1]); B.C.push(...col); } }, CON = [.50, .455, .375], DK = [.105, .097, .088], TW = [.60, .56, .48], CB = [.52, .49, .43];
    const span = (pts, w, zd) => { // pts: [x, y, s]
      for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * w, ny = (b[0] - a[0]) / l * w, z0 = zd(a[2]), z1 = zd(b[2]), at = (q, s, z) => [q[0] + nx * s, q[1] + ny * s, z];
        quad(at(a, -1, z0), at(b, -1, z1), at(b, 1, z1), at(a, 1, z0), DK); for (const s of [-1, 1]) quad(at(a, s, z0 - 1.7), at(b, s, z1 - 1.7), at(b, s, z1 + .95), at(a, s, z0 + .95), CON); quad(at(a, 1, z0 - 1.7), at(b, 1, z1 - 1.7), at(b, -1, z1 - 1.7), at(a, -1, z0 - 1.7), CON);
        quad(at(a, -.02, z0 + .04), at([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], -.02, (z0 + z1) / 2 + .04), at([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], .02, (z0 + z1) / 2 + .04), at(a, .02, z0 + .04), [.5, .47, .4]);
        for (let k = 0; k <= 1; k += .25) for (let s = -1; s <= 1; s += .25) this.decks.set(key(lerp(a[0], b[0], k) + nx * s, lerp(a[1], b[1], k) + ny * s), lerp(z0, z1, k)); } };
    const box = (o, u, v, u0, u1, v0, v1, z0, z1, col) => { const p = (a, b, z) => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, z]; quad(p(u0, v0, z0), p(u1, v0, z0), p(u1, v0, z1), p(u0, v0, z1), col); quad(p(u1, v1, z0), p(u0, v1, z0), p(u0, v1, z1), p(u1, v1, z1), col); quad(p(u0, v1, z0), p(u0, v0, z0), p(u0, v0, z1), p(u0, v1, z1), col); quad(p(u1, v0, z0), p(u1, v1, z0), p(u1, v1, z1), p(u1, v0, z1), col); quad(p(u0, v0, z1), p(u1, v0, z1), p(u1, v1, z1), p(u0, v1, z1), col); };
    // the 14 July bridge hangs from two towers, as in the film
    { const a = [-315, 985], b = [-262, 560], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], v = [-u[1], u[0]], zd = s => 3 + 8.5 * Math.pow(Math.max(0, Math.sin(PI * clamp(s / L, 0, 1))), .6), N = 60, pts = []; for (let i = 0; i <= N; i++) pts.push([a[0] + u[0] * L * i / N, a[1] + u[1] * L * i / N, L * i / N]); span(pts, 10, zd);
      const t0 = L * .425, t1 = L * .775; for (const s of [t0, t1]) { for (const w of [-11.2, 11.2]) box(a, u, v, s - 1.4, s + 1.4, w - 1.1, w + 1.1, -2, 40, TW); for (const z of [37, 24]) box(a, u, v, s - 1.1, s + 1.1, -11, 11, z, z + 2.6, TW); box(a, u, v, s - 4, s + 4, -15, 15, -2, 2.2, CON); }
      const cz = s => { if (s >= t0 && s <= t1) { const x = (s - (t0 + t1) / 2) / ((t1 - t0) / 2); return zd(s) + 2.5 + (39 - zd(t0) - 2.5) * x * x; } const x = s < t0 ? s / t0 : (L - s) / (L - t1); return lerp(zd(s) + .6, 39, Math.pow(x, 1.15)); };
      for (const w of [-11.2, 11.2]) { for (let i = 0; i < 70; i++) { const s = L * i / 70, e = L * (i + 1) / 70, z0 = cz(s), z1 = cz(e), p = (q, dw, z) => [a[0] + u[0] * q + v[0] * (w + dw), a[1] + u[1] * q + v[1] * (w + dw), z]; quad(p(s, 0, z0 - .32), p(e, 0, z1 - .32), p(e, 0, z1 + .32), p(s, 0, z0 + .32), CB); quad(p(s, -.32, z0), p(e, -.32, z1), p(e, .32, z1), p(s, .32, z0), CB); }
        for (let s = 6; s < L - 5; s += 6) box(a, u, v, s - .09, s + .09, w * .93 - .09, w * .93 + .09, zd(s), cz(s), CB); } }
    for (const { c, p } of this.main) { // walk the road, keep the wet stretches
      const q = []; let s = 0; for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]), n = Math.max(1, Math.ceil(l / 8)); for (let k = i > 1 ? 1 : 0; k <= n; k++) q.push([lerp(p[i - 1][0], p[i][0], k / n), lerp(p[i - 1][1], p[i][1], k / n), s + l * k / n]); s += l; }
      let i = 0; while (i < q.length) { if (!this.isWet(q[i][0], q[i][1])) { i++; continue; } let j = i, dry = 0; while (j + 1 < q.length && dry < 5) { j++; dry = this.isWet(q[j][0], q[j][1]) ? 0 : dry + 1; } j -= dry; const a = Math.max(0, i - 9), b = Math.min(q.length - 1, j + 9), len = q[b][2] - q[a][2];
        const mx = (q[i][0] + q[j][0]) / 2, my = (q[i][1] + q[j][1]) / 2, near = Math.abs(mx + 290) < 60 && Math.abs(my - 770) < 230; if (q[j][2] - q[i][2] > 40 && !near) { const t = q.slice(a, b + 1), s0 = q[a][2], w = c === 2 ? 8.6 : 5.6, r0 = a > 0 || i > 0 ? 1 : 0, zd = s => { const x = s - s0, e = Math.min(i > 0 ? x : 1e9, j < q.length - 1 ? len - x : 1e9); return .3 + 8 * smooth(0, 90, e); };
          span(t, w, zd); for (let k = i; k <= j; k += 5) { const h = q[k], n = q[Math.min(k + 1, q.length - 1)], m = q[Math.max(0, k - 1)], l = Math.hypot(n[0] - m[0], n[1] - m[1]) || 1, u = [(n[0] - m[0]) / l, (n[1] - m[1]) / l]; if (zd(h[2]) > 3) box(h, u, [-u[1], u[0]], -1, 1, -w * .8, w * .8, -2, zd(h[2]) - 1.7, CON); } }
        i = j + 1; } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(B.P, 3)); g.setAttribute('col', new T.Float32BufferAttribute(B.C, 3)); g.computeVertexNormals(); this.solid(g);
    this.deckZ = (x, y) => this.decks.get(key(x, y)) || 0;
  }
  // any plain painted mesh in world space
  solid(g) {
    this.mSolid ||= this.mat('in vec3 col; out vec3 vw,vn,vc; void main(){ vec4 w=modelMatrix*vec4(position,1.); vw=w.xyz; vn=mat3(modelMatrix)*normal; vc=col; gl_Position=projectionMatrix*viewMatrix*w; }', 'in vec3 vw,vn,vc; uniform float uLit; void main(){ vec3 n=normalize(vn); if(!gl_FrontFacing) n=-n; float d=distance(cameraPosition,vw); float nz=texture(uNoise,vec2(vw.x+vw.z,vw.y*.4)*.04).g; bool win=vc.b>1.5; vec3 a=win?vec3(.03,.045,.05):vc*(.78+.44*nz); vec3 c=a*lightOn(n,.95,shadow(vw,n)); if(win){ vec3 v=normalize(cameraPosition-vw); vec3 r=reflect(-v,n); c+=skyBase(abs(r.y))*(.06+.5*pow(1.-max(dot(n,v),0.),4.)); vec2 q=floor(vec2(vw.x+vw.z,vw.y)/vec2(3.4,3.6)); float h=fract(sin(dot(q,vec2(41.3,289.1)))*43758.5453); c+=vec3(1.,.62,.30)*step(h,uLit)*uLights*1.1; } O=vec4(finish(air(c,d)),1.); }', { side: T.DoubleSide });
    const m = new T.Mesh(g, this.mSolid); this.S.add(m); if (this.SS) { const s = new T.Mesh(g, this.depthMat); s.frustumCulled = false; this.SS.add(s); } return m;
  }

  tower() { // the Presidency Tower from its 18 mapped parts, fins and all
    const P = [], N = [], C = [], x0 = -2405, x1 = -2378, y0 = -1718, y1 = -1694, W = x1 - x0, D = y1 - y0, cx = (x0 + x1) / 2, cz = -(y0 + y1) / 2, con = [.60, .53, .42], glass = [.03, .05, 2], dark = [.045, .05, .047];
    const add = (g, x, y, z, c) => { const q = g.index ? g.toNonIndexed() : g, a = q.attributes.position.array; for (let i = 0; i < a.length; i += 3) { P.push(a[i] + x + cx, a[i + 1] + y, a[i + 2] + z + cz); C.push(...c); } N.push(...q.attributes.normal.array); }, box = (w, h, d, x, y, z, c) => add(new T.BoxGeometry(w, h, d), x, y, z, c);
    box(17, 10.8, 15, 0, 5.4, 0, glass);
    for (let i = 0; i <= 6; i++) for (const e of [-1, 1]) { box(1, 10.8, 1, -W / 2 + .5 + i * (W - 1) / 6, 5.4, e * (D / 2 - .5), con); box(1, 10.8, 1, e * (W / 2 - .5), 5.4, -D / 2 + .5 + i * (D - 1) / 6, con); }
    box(W + 2, .6, D + 2, 0, 10.5, 0, con);
    const block = (b, t) => { const h = t - b, fl = Math.round(h / 3.6); box(W - 1.2, h, D - 1.2, 0, b + h / 2, 0, glass);
      for (let i = 0; i <= 18; i++) for (const e of [-1, 1]) box(.32, h, .9, -W / 2 + i * W / 18, b + h / 2, e * D / 2, con);
      for (let i = 1; i < 16; i++) for (const e of [-1, 1]) box(.9, h, .32, e * W / 2, b + h / 2, -D / 2 + i * D / 16, con);
      for (let f = 0; f <= fl; f++) { const y = b + f * h / fl; for (const e of [-1, 1]) { box(W + .9, .38, 1.1, 0, y, e * D / 2, con); box(1.1, .38, D + .9, e * W / 2, y, 0, con); } } };
    block(10.8, 28.8); box(17, 3.6, 15, 0, 30.6, 0, dark); box(W + 1.6, .6, D + 1.6, 0, 32.1, 0, con); block(32.4, 75.6); box(W + 1.6, .8, D + 1.6, 0, 75.9, 0, con);
    const v = new T.CylinderGeometry(4, 4, W - 2, 20, 1, false, 0, PI); v.rotateZ(PI / 2); v.rotateX(-PI / 2); add(v, 0, 76.3, 0, con);
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('col', new T.Float32BufferAttribute(C, 3)); this.solid(g);
  }
  // which building is under this point of the screen
  pick(nx, ny) {
    const ray = this.ray ||= new T.Raycaster(); ray.setFromCamera(new T.Vector2(nx, ny), this.cam); const h = ray.intersectObjects(this.chunks.map(c => c.me), false)[0];
    let best = h ? h.distance : 1e9, mark = null; const o = ray.ray.origin, r = ray.ray.direction; // places with a model of their own answer by name
    for (const m of this.marks) { const p = [o.x - m.o[0], -o.z - m.o[1]], q = [r.x, -r.z], O = [p[0] * m.x[0] + p[1] * m.x[1], o.y, p[0] * m.z[0] + p[1] * m.z[1]], D = [q[0] * m.x[0] + q[1] * m.x[1], r.y, q[0] * m.z[0] + q[1] * m.z[1]]; let a = 0, b = 1e9; for (let i = 0; i < 3; i++) { const s = (m.b[i * 2] - O[i]) / D[i], t = (m.b[i * 2 + 1] - O[i]) / D[i]; a = Math.max(a, Math.min(s, t)); b = Math.min(b, Math.max(s, t)); } if (a < b && a < best) { best = a; mark = m.id; } }
    if (mark) return mark; if (!h) return -1;
    return h.object.geometry.attributes.bid.array[h.object.geometry.index.array[h.faceIndex * 3]] | 0;
  }
  project(v) { return (this.pj ||= new T.Vector3()).set(v.x, v.y, v.z).project(this.cam); }
  select(i) { this.U.uSel.value = typeof i === 'number' ? i : -1; }

  // ---------------------------------------------------------------- cars and street lamps
  async cars(N, url) {
    const body = url ? await (await fetch(url)).json() : null;
    const roads = this.main.map(({ c, p }) => { const cum = [0]; for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return { c, p, cum, len: cum[cum.length - 1], one: c > 3 }; }), gate = (roads.find(r => r.c === 4) || roads[0]).p[0], used = roads.filter(r => r.len > .5 && r.p.some(q => Math.hypot(q[0] - gate[0], q[1] - gate[1]) < 1100 || this.quads.some(z => q[0] > z[0] - 250 && q[0] < z[2] + 250 && q[1] > z[1] - 250 && q[1] < z[3] + 250))); this.net = used; this.nodes = new Map(); for (const r of used) r.p.forEach((q, i) => { const k = Math.round(q[0]) + ',' + Math.round(q[1]); (this.nodes.get(k) || this.nodes.set(k, []).get(k)).push([r, i]); });
    let tot = 0; for (const r of used) { r.at = tot; tot += r.len * (r.c === 4 ? 4 : 1); }
    // a saloon seen from above: body, cabin with dark glass, lights; x is forward
    const P = [], NR = [], C = [], face = (a, b, c, d, col) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; for (const q of [a, b, c, a, c, d]) { P.push(...q); NR.push(n[0] / l, n[1] / l, n[2] / l); C.push(...col); } };
    const PAINT = [2, 2, 2], GL = [.018, .022, .026], BLK = [.02, .02, .02], prof = [[-2.2, .35], [-2.25, .85], [-1.55, .98], [-.95, 1.42], [.35, 1.45], [1.05, .98], [2.05, .82], [2.2, .55], [2.2, .32]], W = i => i === 3 || i === 4 ? .66 : i === 0 || i === 8 ? .84 : .88;
    for (let i = 1; i < prof.length; i++) { const a = prof[i - 1], b = prof[i], w0 = W(i - 1), w1 = W(i), col = i === 3 || i === 5 ? GL : PAINT; face([a[0], a[1], w0], [b[0], b[1], w1], [b[0], b[1], -w1], [a[0], a[1], -w0], col); }
    for (const s of [1, -1]) { face([-2.2, .3, .86 * s], [2.2, .3, .86 * s], [2.05, .84, .88 * s], [-2.2, .88, .88 * s], PAINT); face([-1.55, .9, .88 * s], [1.05, .9, .88 * s], [.35, 1.43, .67 * s], [-.95, 1.40, .67 * s], GL); for (const x of [-1.35, 1.35]) face([x - .33, 0, .89 * s], [x + .33, 0, .89 * s], [x + .30, .62, .89 * s], [x - .30, .62, .89 * s], BLK); for (const z of [.52]) { face([2.21, .52, z * s - .2], [2.21, .52, z * s + .2], [2.21, .74, z * s + .2], [2.21, .74, z * s - .2], [9, 8, 6]); face([-2.26, .62, z * s - .22], [-2.26, .62, z * s + .22], [-2.26, .82, z * s + .22], [-2.26, .82, z * s - .22], [9, .5, .2]); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(NR, 3)); g.setAttribute('col', new T.Float32BufferAttribute(C, 3));
    const m = this.mat('in vec3 col; out vec3 vw,vn,vc; flat out float vl; void main(){ vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vw=w.xyz; vn=mat3(instanceMatrix)*normal; vl=col.r>8.?(col.g>4.?1.:2.):0.; vc=col.r>1.5&&vl<.5?instanceColor:col; gl_Position=projectionMatrix*viewMatrix*w; }', 'in vec3 vw,vn,vc; flat in float vl; void main(){ vec3 n=normalize(vn); if(!gl_FrontFacing) n=-n; float d=distance(cameraPosition,vw); vec3 v=normalize(cameraPosition-vw), r=reflect(-v,n); vec3 a=vl>.5?vec3(.35):vc; vec3 c=a*lightOn(n,.85,shadow(vw,n))+skyBase(abs(r.y))*(.03+.4*pow(1.-max(dot(n,v),0.),5.)); c+=uSunCol*pow(max(dot(r,uSunDir),0.),60.)*.25; if(vl>.5) c+=(vl<1.5?vec3(1.,.86,.62)*7.:vec3(1.,.07,.03)*3.2)*uLights; O=vec4(finish(air(c,d)),1.); }', { side: T.DoubleSide });
    if (body) { const B = body.car0, q = new T.BufferGeometry(), c = []; for (let i = 0; i < B.c.length; i += 3) { const r = B.c[i], gg = B.c[i + 1], b = B.c[i + 2], pt = r === B.paint[0] && gg === B.paint[1] && b === B.paint[2], y = B.p[i + 1]; if (pt) c.push(2, 2, 2); else if (r > 110 && gg < 70) c.push(9, .5, .2); else if (r > 190 && y > .5) c.push(9, 8, 6); else c.push((r / 255) ** 2, (gg / 255) ** 2, (b / 255) ** 2); } q.setAttribute('position', new T.Float32BufferAttribute(B.p, 3)); q.setAttribute('normal', new T.Float32BufferAttribute(B.n, 3)); q.setAttribute('col', new T.Float32BufferAttribute(c, 3)); q.setIndex(B.i); this.fine = new T.InstancedMesh(q, m, 260); this.fine.frustumCulled = false; this.fine.setColorAt(0, new T.Color()); this.S.add(this.fine); }
    const o = this.carMesh = new T.InstancedMesh(g, m, N), K = new T.Color(), col = [[.62, .61, .58], [.62, .61, .58], [.30, .31, .32], [.02, .02, .022], [.16, .012, .010], [.62, .27, .015], [.62, .27, .015], [.075, .085, .095]]; o.frustumCulled = false; this.S.add(o);
    this.fleet = []; let k = 0; for (let i = 0; i < N; i++) { const t = (i * 7919 % N + .5) / N * tot; k = used.findIndex((r, j) => j === used.length - 1 || used[j + 1].at > t); const r = used[k], dir = r.one || i % 2 ? 1 : -1; this.fleet.push({ r, s: hash(i * 1.3) * r.len, v: 8 + 7 * hash(i * 2.1), dir, ln: r.one && i % 4 < 2 ? -1.9 : 1.9, id: i, n: 0 }); this.fleet[i].col = col[i * 5 % 8]; o.setColorAt(i, K); }
    this.wayOut(); for (let j = 0, s = 0; this.way && j < 14; j++, s += 62) { let d = s, i = 0; while (i < this.way.length && d > this.way[i][4]) d -= this.way[i++][4]; if (i < this.way.length) this.send(this.fleet[j * 2 + (j & 1)], i, d); }
    // pools of headlight on the road ahead
    const pg = new T.PlaneGeometry(13, 5); pg.rotateX(-PI / 2); pg.translate(8, .12, 0); const pm = this.mat('out vec2 q; out vec3 vw; void main(){ q=uv; vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vw=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }', 'in vec2 q; in vec3 vw; void main(){ vec2 p=vec2(q.x,(q.y-.5)*2.); float a=smoothstep(0.,.18,p.x)*pow(1.-p.x,1.5)*exp(-p.y*p.y*3.5/(.25+p.x)); float d=distance(cameraPosition,vw); O=vec4(vec3(1.,.78,.48)*a*.34*uLights*exp(-d/1500.),1.); }', { transparent: true, depthWrite: false, blending: T.AdditiveBlending });
    this.beams = new T.InstancedMesh(pg, pm, N); this.beams.instanceMatrix = o.instanceMatrix; this.beams.frustumCulled = false; this.beams.renderOrder = 4; this.S.add(this.beams); if (this.fine) { this.beams2 = new T.InstancedMesh(pg, pm, 260); this.beams2.instanceMatrix = this.fine.instanceMatrix; this.beams2.frustumCulled = false; this.beams2.renderOrder = 4; this.S.add(this.beams2); }
  }
  // a drive from inside the campus to the exit, so the way out is never empty: worked back from the gate, road by road
  wayOut() {
    const x = this.net.find(r => r.c === 4); if (!x) return; const ang = (q, i, d) => { const a = q.p[i], b = q.p[i + d], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const todo = [{ q: x, i: 0, d: 1, m: x.len, next: null }], seen = new Set([x]); let best = null;
    while (todo.length) { const t = todo.shift(), a = t.q.p[t.i]; if (t.q !== x && (!best || t.m > best.m)) best = t; if (t.m > 1000) break; const f = ang(t.q, t.i, t.d);
      for (const [q, i] of this.nodes.get(Math.round(a[0]) + ',' + Math.round(a[1]))) { const L = q.p.length - 1; if (seen.has(q) || q.c > 3 || (i !== 0 && i !== L)) continue; const d = i === L ? 1 : -1, g = ang(q, i, -d); if (-g[0] * f[0] - g[1] * f[1] < -.3) continue; seen.add(q); todo.push({ q, i: L - i, d, m: t.m + q.len, next: t }); } }
    if (!best) return; this.way = []; for (let t = best; t; t = t.next) this.way.push([t.q, t.i, t.d, 0, t.q.len]);
  }
  send(c, i, d) { const w = this.way[i]; c.r = w[0]; c.dir = w[2]; c.s = w[2] > 0 ? d : w[0].len - d; c.wi = i + 1; c.x = undefined; c.ln = w[0].one && c.id & 1 ? -1.9 : 1.9; }
  // at the end of a road a car takes one that carries on from there; where the map stops it starts again out of sight
  turn(c) {
    const r = c.r, L = r.p.length - 1, e = c.dir > 0 ? L : 0, a = r.p[e], b = r.p[e - c.dir], h = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, hx = (a[0] - b[0]) / h, hy = (a[1] - b[1]) / h, over = c.dir > 0 ? c.s - r.len : -c.s, W = []; let sum = 0; c.n++;
    for (const [q, i] of this.nodes.get(Math.round(a[0]) + ',' + Math.round(a[1]))) for (const d of [1, -1]) { const t = q.p[i + d]; if (q === r || !t || (q.one && d < 0)) continue; const l = Math.hypot(t[0] - q.p[i][0], t[1] - q.p[i][1]) || 1, k = ((t[0] - q.p[i][0]) * hx + (t[1] - q.p[i][1]) * hy) / l; if (k < -.5) continue; const w = .3 + (k + .5) ** 2; W.push([q, i, d, w]); sum += w; }
    if (c.wi && c.wi < this.way.length) { W.length = 0; W.push(this.way[c.wi++]); sum = 0; } else c.wi = 0;
    if (!W.length) { const p = this.cam.position; for (let t = 0; t < 12; t++) { const q = this.net[hash(c.id * .37 + c.n * 1.71 + t * 3.3) * this.net.length | 0]; if (q.len < 25 || Math.hypot(q.p[0][0] - p.x, q.p[0][1] + p.z) < 700) continue; c.r = q; break; } c.s = hash(c.id + c.n) * c.r.len; c.dir = c.r.one || c.n & 1 ? 1 : -1; c.x = undefined; if (!c.r.one) c.ln = 1.9; return; }
    let t = hash(c.id * .73 + c.n * 1.37) * sum, w = W[0]; for (const q of W) { w = q; if ((t -= q[3]) <= 0) break; }
    if (!w[0].one) c.ln = 1.9; else if (!r.one) c.ln = c.n & 1 ? 1.9 : -1.9; c.r = w[0]; c.dir = w[2]; c.s = w[0].cum[w[1]] + w[2] * over;
  }
  drive(dt, frac, speed) {
    const o = this.carMesh; if (!o) return; const n = Math.round(this.fleet.length * clamp(frac, 0, 1)), M = o.instanceMatrix.array, e = this.cam.position, F = this.fine, near = 420 * 420; let k = 0, f = 0; this.beams.visible = this.U.uLights.value > .05; if (this.beams2) this.beams2.visible = this.beams.visible;
    this.gt = (this.gt || 0) + dt * speed; if (this.way && this.gt > 6) { this.gt = 0; const a = this.way[0][0].p[this.way[0][1]], far = (x, y) => Math.hypot(x - e.x, y + e.z) > 600; // one more car sets off for the exit, taken from far away
      if (far(a[0], a[1])) for (let j = 0; j < 40; j++) { this.gi = ((this.gi || 0) + 1) % n; const c = this.fleet[this.gi]; if (!c.wi && c.x !== undefined && far(c.x, c.y)) { this.send(c, 0, 0); break; } } }
    const out = this.fleet.filter((c, i) => i < n && c.r.c === 4); for (const c of out) { c.hold = false; for (const q of out) if (q !== c && q.ln === c.ln && (q.s > c.s || (q.s === c.s && q.id < c.id)) && q.s - c.s < 8) c.hold = true; } // no car drives into the one ahead at the gate
    for (let i = 0; i < n; i++) { const c = this.fleet[i]; if (!c.hold || c.r.c !== 4) c.s += c.dir * (c.r.one ? 6.5 : c.v) * speed * dt; for (let j = 0; j < 6 && (c.s < 0 || c.s > c.r.len); j++) this.turn(c); const r = c.r; c.s = clamp(c.s, 0, r.len); let a = 0, b = r.cum.length - 1; while (b - a > 1) { const m = a + b >> 1; if (r.cum[m] <= c.s) a = m; else b = m; }
      const p = r.p[a], q = r.p[b], l = r.cum[b] - r.cum[a] || 1, t = (c.s - r.cum[a]) / l, tx = (q[0] - p[0]) / l * c.dir, ty = (q[1] - p[1]) / l * c.dir, gx = lerp(p[0], q[0], t) + ty * c.ln, gy = lerp(p[1], q[1], t) - tx * c.ln;
      if (c.x === undefined || Math.abs(gx - c.x) + Math.abs(gy - c.y) > 45) { c.x = gx; c.y = gy; c.hx = tx; c.hy = ty; c.z = undefined; } else { const k = 1 - Math.exp(-3.5 * dt); c.x += (gx - c.x) * k; c.y += (gy - c.y) * k; c.hx += (tx - c.hx) * k; c.hy += (ty - c.hy) * k; } // round the corners
      const hl = Math.hypot(c.hx, c.hy) || 1, ux = c.hx / hl, uy = c.hy / hl, x = c.x, y = c.y; let z = this.deckZ(x, y); c.z = z = c.z === undefined ? z : lerp(c.z, z, .3); if (z < .3) z = .2;
      const d = (x - e.x) ** 2 + (z - e.y) ** 2 + (y + e.z) ** 2, C = o.instanceColor.array, T4 = [ux, 0, -uy, 0, 0, 1, 0, 0, uy, 0, ux, 0, x, z, -y, 1]; if (d > 2.5e7) continue;
      if (F && d < near && f < 260) { F.instanceMatrix.array.set(T4, f * 16); F.instanceColor.array.set(c.col, f * 3); f++; } else { M.set(T4, k * 16); C.set(c.col, k * 3); k++; } }
    o.count = k; o.instanceMatrix.needsUpdate = o.instanceColor.needsUpdate = true; if (F) { F.count = f; F.instanceMatrix.needsUpdate = F.instanceColor.needsUpdate = true; } this.beams.count = k; if (this.beams2) this.beams2.count = f;
  }
  lamps() {
    const P = []; for (const { c, p } of this.main) { if (c > 4) continue; let s = 14, side = 1; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!l) continue; while (s < l) { const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, x = a[0] + ux * s, y = a[1] + uy * s, w = 5 * side; P.push(x - uy * w, this.deckZ(x, y) + 8.5, -(y + ux * w)); side = -side; s += this.mobile ? 60 : 30; } s -= l; } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
    const m = this.mat('uniform vec2 uRes; uniform float uLights; out float vd; void main(){ vec4 q=viewMatrix*vec4(position,1.); vd=-q.z; gl_Position=projectionMatrix*q; gl_PointSize=uLights<.02?0.:clamp(uRes.y*5.5/vd,2.2,uRes.y*.10); }', 'in float vd; void main(){ if(uLights<.02) discard; vec2 q=gl_PointCoord*2.-1.; float r=length(q); float a=exp(-r*r*70.)*1.6+pow(max(0.,1.-r),3.)*.22; O=vec4(vec3(1.,.66,.34)*a*uLights*mix(.25,1.,exp(-vd/2600.)),1.); }', { transparent: true, depthWrite: false, blending: T.AdditiveBlending });
    const o = new T.Points(g, m); o.frustumCulled = false; o.renderOrder = 5; o.userData.flat = true; this.S.add(o); this.lampCount = P.length / 3;
  }

  // ---------------------------------------------------------------- shadows: one sharp map near the camera, one wide map behind it
  makeShadow() {
    this.SS = new T.Scene(); this.SS.matrixWorldAutoUpdate = false; this.sm = [0, 1].map(i => { const d = new T.DepthTexture(2048, 2048, T.UnsignedIntType); d.compareFunction = T.LessEqualCompare; d.minFilter = d.magFilter = T.LinearFilter; const t = new T.WebGLRenderTarget(2048, 2048, { depthTexture: d, depthBuffer: true }); this.U['uSh' + i].value = d; const c = new T.OrthographicCamera(-1, 1, 1, -1, 1, 9000); return { t, c, key: '' }; });
    this.depthMat = new T.ShaderMaterial({ vertexShader: 'void main(){ gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', fragmentShader: 'void main(){ gl_FragColor=vec4(1.); }', side: T.DoubleSide });
  }
  drawShadows() {
    const U = this.U; if (!this.sm || !U.uShOn.value) return; const dir = U.uSunDir.value; if (dir.y < .02) return;
    const f = this.focus || new T.Vector3(), d = this.cam.position.distanceTo(f), low = clamp(this.cam.position.y * 2.2, 160, 2600), fw = this.cam.getWorldDirection(new T.Vector3()); fw.y = 0; fw.normalize();
    const sizes = [clamp(low * .9, 150, 900), clamp(low * 3 + 500, 1000, 4200)], bias = new T.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);
    this.sm.forEach((s, i) => {
      const z = sizes[i], q = Math.pow(1.25, Math.round(Math.log(z) / Math.log(1.25))), at = new T.Vector3().copy(this.cam.position).setY(0).addScaledVector(fw, Math.min(q * .72, d * 1.2)); const g = q * .25; at.x = Math.round(at.x / g) * g; at.z = Math.round(at.z / g) * g;
      const key = [q.toFixed(0), at.x.toFixed(0), at.z.toFixed(0), dir.x.toFixed(2), dir.y.toFixed(2)].join(); if (key === s.key && !this.shadowDirty) return; if (i === 1 && !this.shadowDirty && this.tick - (s.at || -99) < 6) return; s.key = key; s.at = this.tick;
      const c = s.c; c.left = c.bottom = -q; c.right = c.top = q; c.near = 10; c.far = 7000; c.position.copy(at).addScaledVector(dir, 3500); c.lookAt(at); c.updateMatrixWorld(); c.updateProjectionMatrix(); U['uSM' + i].value.multiplyMatrices(bias, c.projectionMatrix).multiply(c.matrixWorldInverse);
      const R = this.R, fr = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
      for (const ch of this.chunks) { if (!ch.sh) { ch.sh = new T.Mesh(ch.me.geometry, this.depthMat); ch.sh.frustumCulled = false; this.SS.add(ch.sh); } ch.sh.visible = fr.intersectsSphere(ch.me.geometry.boundingSphere); }
      U.uSh0.value = U.uSh1.value = this.blank ||= this.blankDepth(); R.setRenderTarget(s.t); R.clear(); R.render(this.SS, c); R.setRenderTarget(null); U.uSh0.value = this.sm[0].t.depthTexture; U.uSh1.value = this.sm[1].t.depthTexture;
    }); this.shadowDirty = false;
  }
  // the river mirrors the banks when the camera is low enough to see it
  drawMirror() {
    const c = this.cam, U = this.U, k = this.mirror ? smooth(620, 380, c.position.y) : 0; U.uReflOn.value = 0; if (k <= 0) return; const w = Math.round(U.uRes.value.x * .45), h = Math.round(U.uRes.value.y * .45);
    if (!this.mr) { this.mr = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter }); this.mc = new T.PerspectiveCamera(); } if (this.mr.width !== w || this.mr.height !== h) this.mr.setSize(w, h);
    const m = this.mc, d = c.getWorldDirection(new T.Vector3()); m.position.set(c.position.x, -c.position.y, c.position.z); m.up.set(0, 1, 0); m.lookAt(m.position.x + d.x, m.position.y - d.y, m.position.z + d.z); m.projectionMatrix.copy(c.projectionMatrix); m.projectionMatrixInverse.copy(c.projectionMatrixInverse); m.matrixAutoUpdate = true; m.updateMatrixWorld();
    const hid = []; for (const o of this.S.children) if (o.visible && (o.userData.flat || (o.isGroup) || (o.userData.c && c.position.distanceTo(o.userData.c) - o.userData.r > 1500) || (o.userData.far && c.position.distanceTo(o.geometry.boundingSphere.center) - o.geometry.boundingSphere.radius > 2600))) { o.visible = false; hid.push(o); }
    this.skyMatrix(m); U.uRaw.value = 1; const on = U.uShOn.value; U.uShOn.value = 0; const R = this.R; R.setRenderTarget(this.mr); R.clear(); R.render(this.S, m); R.setRenderTarget(null); U.uShOn.value = on; U.uRaw.value = 0; for (const o of hid) o.visible = true; U.uRefl.value = this.mr.texture; U.uReflOn.value = k;
  }
  skyMatrix(c) { const e = this.inv.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse).elements, p = c.position; for (let i = 0; i < 4; i++) { e[i * 4] -= p.x * e[i * 4 + 3]; e[i * 4 + 1] -= p.y * e[i * 4 + 3]; e[i * 4 + 2] -= p.z * e[i * 4 + 3]; } }
  blankDepth() { const d = new T.DepthTexture(1, 1, T.UnsignedIntType); d.compareFunction = T.LessEqualCompare; const t = new T.WebGLRenderTarget(1, 1, { depthTexture: d }); this.R.setRenderTarget(t); this.R.clear(); this.R.setRenderTarget(null); return d; }

  // ---------------------------------------------------------------- the simulation's colours
  setZones(quads) {
    const n = quads.length, z = this.zoneTex = new T.DataTexture(new Float32Array(n * 4), n, 1, T.RGBAFormat, T.FloatType); z.needsUpdate = true; this.U.uZone.value = z; this.quads = quads;
    const s = quads[0][2] - quads[0][0], x0 = Math.min(...quads.map(q => q[0])), y0 = Math.min(...quads.map(q => q[1])), x1 = Math.max(...quads.map(q => q[2])), y1 = Math.max(...quads.map(q => q[3])); const w = Math.round((x1 - x0) / s) + 2, h = Math.round((y1 - y0) / s) + 2;
    this.hg = { s, x0: x0 - s, y0: y0 - s, w, h }; const t = this.heatTex = new T.DataTexture(new Float32Array(w * h * 4), w, h, T.RGBAFormat, T.HalfFloatType); t.image.data = new Uint16Array(w * h * 4); t.magFilter = t.minFilter = T.LinearFilter; this.U.uHeat.value = t; this.U.uHeatBox.value.set(x0 - s, x0 - s + w * s, y0 - s, y0 - s + h * s);
  }
  paint(cols) { // one colour per zone, 0 to 1
    if (!this.zoneTex) return; const d = this.zoneTex.image.data, g = this.hg, w = g.w, h = g.h, C = new Float32Array(w * h * 4); cols.forEach((c, i) => { d.set([c[0], c[1], c[2], 1], i * 4); const q = this.quads[i], a = Math.round((q[0] - g.x0) / g.s), b = Math.round((q[1] - g.y0) / g.s); C.set([c[0], c[1], c[2], 1], (b * w + a) * 4); }); this.zoneTex.needsUpdate = true;
    const o = this.heatTex.image.data, H = T.DataUtils.toHalfFloat; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (C[i + 3]) { for (let k = 0; k < 4; k++) o[i + k] = H(C[i + k]); continue; } let s = [0, 0, 0], n = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = (Y * w + X) * 4; if (C[j + 3]) { n++; for (let k = 0; k < 3; k++) s[k] += C[j + k]; } } for (let k = 0; k < 3; k++) o[i + k] = H(n ? s[k] / n : 0); o[i + 3] = 0; } this.heatTex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- time of day
  setHour(h) {
    this.hour = h; const s = sunFor(h), L = lightAt(s.el), U = this.U, el = Math.max(s.el, 1.5) * PI / 180, az = s.az * PI / 180; U.uSunDir.value.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)); if (s.el < -1) U.uSunDir.value.y = -.1;
    L.sky.forEach((c, i) => U.uSky.value[i].set(...c)); U.uSkyK.value = L.k; U.uSunCol.value.set(...L.sun); U.uUp.value.set(...L.up); U.uSide.value.set(...L.side); U.uDust.value.set(...L.dust); U.uLn.value = L.ln; U.uMx.value = L.mx; U.uGlow.value = L.glow; U.uExpo.value = L.expo; U.uNoon.value = L.noon; this.ln = L.ln;
    U.uNight.value = smooth(9, -3, s.el); U.uLights.value = smooth(13, 3, s.el); const hh = ((h % 24) + 24) % 24; U.uLit.value = hh < 5 ? lerp(.30, .10, smooth(0, 3, hh)) : hh < 8 ? lerp(.10, .34, smooth(4.5, 6, hh)) : hh > 21 ? lerp(.62, .30, smooth(21, 24, hh)) : .62;
  }
  render(dt) {
    this.tick = (this.tick || 0) + 1; const U = this.U, c = this.cam; U.uTime.value += dt; c.updateMatrixWorld(); const h = c.position.y, p0 = c.position; U.uLn.value = this.ln * (1 + Math.max(0, h - 160) / 330); U.uFogStart.value = 90 + Math.max(0, h - 500) * .9;
    for (const ch of this.chunks) if (ch.roofs) { const d = c.position.distanceTo(ch.c) - ch.r * .7, on = d < (this.mobile ? 350 : 800); if (on && !ch.junk && !this.busy) { this.clutter(ch); this.busy = true; } if (ch.junk) ch.junk.visible = on; } this.busy = false;
    const F = this.fr ||= new T.Frustum(), B = this.ball ||= new T.Sphere(); F.setFromProjectionMatrix(this.pv ||= new T.Matrix4()); this.pv.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); F.setFromProjectionMatrix(this.pv);
    for (const o of this.wood || []) { const u = o.userData, d = Math.max(1, p0.distanceTo(u.c) - u.r); B.center.copy(u.c); B.radius = u.r; o.visible = u.on && d < 9000 && F.intersectsSphere(B); o.geometry.instanceCount = Math.ceil(u.n * clamp(this.leaf * 900 / d, .12, 1)); if (u.s) u.s.visible = u.on && d < 1500; }
    for (const f of this.sights) f(p0);
    this.drawShadows(); this.R.info.reset(); this.drawMirror(); this.skyMatrix(c); // directions only, so the camera's own place is taken out
    this.R.clear(); this.R.render(this.S, c);
  }
}
