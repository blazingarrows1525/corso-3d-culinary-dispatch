import { THERMAL_MAX_C, THERMAL_MIN_C, THERMAL_STOPS } from "@/lib/thermal";
import { createResolutionGovernor, type GpuTier } from "@/lib/gpu-runtime";

/**
 * Raw WebGL2 renderer that turns one food photograph into a lit relief you can lean around:
 * a depth map is raymarched per pixel, normals from depth and luminance catch a movable light,
 * steam rises out of the food mask, and a glass lens shows the modelled heat field.
 */

const VERT = `#version 300 es
in vec2 p; out vec2 vUv;
void main(){ vUv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 frag;
uniform sampler2D uPhoto, uMap;
uniform vec2 uRes, uPhotoSize, uFocal, uView, uLens;
uniform float uTime, uLensR, uLensMix, uThermalAll, uRelief, uSteam, uLight, uServe, uAmbient, uSplit, uServeB, uFade, uZoom;
uniform vec3 uRamp[9];

float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; mat2 m=mat2(1.6,1.2,-1.2,1.6);
  for(int i=0;i<OCT;i++){ s+=a*noise(p); p=m*p; a*=.5; } return s; }

vec3 atlas(vec2 uv){ // depth | mask | heat, three greyscale tiles
  uv=clamp(uv,vec2(.004),vec2(.996)); float y=uv.y;
  return vec3(texture(uMap,vec2(uv.x/3.,y)).r, texture(uMap,vec2((uv.x+1.)/3.,y)).r, texture(uMap,vec2((uv.x+2.)/3.,y)).r); }
float depthAt(vec2 uv){ uv=clamp(uv,vec2(.004),vec2(.996)); return texture(uMap,vec2(uv.x/3.,uv.y)).r; }
vec3 photo(vec2 uv){ vec3 c=texture(uPhoto,clamp(uv,0.,1.)).rgb; return pow(c,vec3(2.2)); }

// object-fit: cover with a focal point, plus a hair of overscan so the relief never shows an edge
vec2 cover(vec2 uv){
  float a=uRes.x/uRes.y, b=uPhotoSize.x/uPhotoSize.y; vec2 s=a>b?vec2(1.,b/a):vec2(a/b,1.);
  s/=uZoom; vec2 o=(1.-s)*uFocal; return o+uv*s; }

vec2 march(vec2 uv, vec2 dir){ // steep parallax with a secant refine, pivoting mid-depth
  vec2 d=dir*uRelief; vec2 cur=uv+d*.5; float h=1.; float st=1./float(STEPS); vec2 du=-d*st;
  float prevGap=0.; vec2 prev=cur;
  for(int i=0;i<STEPS;i++){ float z=depthAt(cur); float gap=h-z;
    if(gap<=0.){ float t=prevGap/(prevGap-gap+1e-5); return mix(prev,cur,t); }
    prev=cur; prevGap=gap; cur+=du; h-=st; }
  return cur; }

vec3 ramp(float t){ t=clamp(t,0.,1.)*8.; int i=int(min(floor(t),7.)); return mix(uRamp[i],uRamp[i+1],t-float(i)); }
vec3 thermal(vec2 uv, float serve){
  vec3 m=atlas(uv); float heat=m.z;
  float T=uAmbient+(serve-uAmbient)*heat;
  T+=(hash(floor(uv*uPhotoSize*.5)+floor(uTime*12.))-.5)*.9;            // sensor noise
  float e=.0035; vec3 K=vec3(.3,.6,.1); float l=dot(photo(uv),K), lx=dot(photo(uv+vec2(e,0)),K), ly=dot(photo(uv+vec2(0,e)),K);
  float mk=smoothstep(.2,.9,m.y); T+=mk*(clamp(l-.22,-.2,.4)*9.-min((abs(l-lx)+abs(l-ly))*26.,11.))*(serve>uAmbient?1.:.35); // surface detail moves along the ramp
  vec3 c=ramp((T-${THERMAL_MIN_C.toFixed(1)})/${(THERMAL_MAX_C - THERMAL_MIN_C).toFixed(1)});
  c+=(1.-mk)*(l-.1)*.10;
  return pow(c,vec3(2.2)); }

float steam(vec2 uv, vec2 scr){
  float src=0.; for(int i=1;i<=6;i++){ float k=float(i)/6.; src+=texture(uMap,vec2((clamp(uv.x,.004,.996)+1.)/3.,clamp(uv.y-k*.30,0.,1.))).r*(1.-k*.72); }
  src/=3.2; float up=1.-smoothstep(.55,1.05,uv.y);
  float asp=uRes.x/uRes.y; vec2 q=vec2(scr.x*asp,scr.y)*vec2(2.1,1.35); float t=uTime;
  vec2 w=vec2(fbm(q+vec2(0.,-t*.22)),fbm(q+vec2(4.7,-t*.27)));
  float a=fbm(q*1.15+w*1.9+vec2(uView.x*.4,-t*.42)); float b=fbm(q*2.6+w*2.4+vec2(9.,-t*.66));
  float d=smoothstep(.36,.92,a)*(.45+.85*b);
  return d*src*up; }

vec3 shade(vec2 uv, vec2 scr){
  vec3 c;
  #if BOKEH>0
  { float z=depthAt(uv); float focus=depthAt(cover(uLens)); float coc=smoothstep(.10,.75,abs(z-focus))*.0052*uLight;
    c=photo(uv); float wsum=1.; vec2 asp=vec2(uPhotoSize.y/uPhotoSize.x,1.);
    if(coc>.0006) for(int i=1;i<=BOKEH;i++){ float r=sqrt(float(i)/float(BOKEH)); float a=float(i)*2.399963; vec2 o=vec2(cos(a),sin(a))*r*coc*asp;
      vec3 s=photo(uv+o); float w=1.+dot(s,vec3(1.6)); c+=s*w; wsum+=w; } c/=wsum; }
  #else
  c=photo(uv);
  #endif
  // normals: broad shape from depth, surface grain from luminance
  vec2 e=vec2(1.6/512.); float dx=depthAt(uv+vec2(e.x,0))-depthAt(uv-vec2(e.x,0)); float dy=depthAt(uv+vec2(0,e.y))-depthAt(uv-vec2(0,e.y));
  vec2 g=1.4/uPhotoSize; vec3 L3=vec3(.3,.6,.1);
  float gx=dot(photo(uv+vec2(g.x,0))-photo(uv-vec2(g.x,0)),L3); float gy=dot(photo(uv+vec2(0,g.y))-photo(uv-vec2(0,g.y)),L3);
  vec3 n=normalize(vec3(-dx*7.-gx*1.7,-dy*7.-gy*1.7,1.));
  float asp=uRes.x/uRes.y; vec3 P=vec3(scr.x*asp,scr.y,depthAt(uv)*.35); vec3 lp=vec3(uLens.x*asp,uLens.y+.10,.62);
  vec3 l=lp-P; float d2=dot(l,l); l/=sqrt(d2); float att=1./(1.+d2*4.2);
  vec3 h=normalize(l+vec3(0,0,1)); float lum=dot(c,L3); float m=atlas(uv).y;
  float spec=pow(max(dot(n,h),0.),46.)*(.25+1.5*smoothstep(.04,.5,lum));
  float flatL=max(dot(vec3(0,0,1),l),0.);
  c*=1.+uLight*(max(dot(n,l),0.)-flatL*.82)*att*2.1;
  c+=uLight*spec*att*vec3(1.,.93,.82)*.34*(.35+.65*m);
  return max(c,0.); }

void main(){
  vec2 scr=vUv; float asp=uRes.x/uRes.y;
  vec2 q=(scr-uLens)*vec2(asp,1.); float r=length(q)/max(uLensR,1e-4); float inside=1.-smoothstep(.985,1.,r); inside*=uLensMix;
  // the lens is glass: it magnifies slightly and bends hard at the rim
  vec2 s2=scr; if(uLensMix>.001&&r<1.){ float k=1.-.10*uLensMix*(1.-r*r)-.0; k+=.16*uLensMix*pow(r,9.); s2=uLens+(scr-uLens)*k; }
  vec2 uv=march(cover(s2),uView);
  vec3 c=shade(uv,scr);
  float serve=uServe; if(uSplit>=0.&&scr.x>uSplit) serve=uServeB;
  float all=uThermalAll; float th=max(inside,all);
  if(th>.001){ vec3 t=thermal(uv,serve);
    if(inside>.001&&r>.82&&all<.5){ float ca=(r-.82)*.012; t.r=thermal(uv+q*ca,serve).r; t.b=thermal(uv-q*ca,serve).b; }
    c=mix(c,t,th); }
  float st=uSteam*(1.-th*.85); if(st>.001){ float d=steam(uv,scr); float lit=1./(1.+dot(q,q)*2.); c=mix(c,vec3(.93,.95,.97)*(.55+.6*lit),clamp(d*st,0.,.72)); }
  if(uLensMix>.001){ // rim, caustic and soft contact shadow
    float rim=smoothstep(.955,.985,r)*(1.-smoothstep(.992,1.012,r)); float ang=atan(q.y,q.x);
    c=mix(c,vec3(.92,.96,.97)*(.55+.45*sin(ang*1.+2.2)),rim*.85*uLensMix);
    c*=1.-.34*uLensMix*(1.-smoothstep(1.,1.22,r))*step(1.,r);
    c+=uLensMix*.10*smoothstep(.62,.0,length(q/uLensR-vec2(-.42,.46)))*step(r,1.); }
  if(uSplit>=0.){ float w=abs(scr.x-uSplit)*uRes.x; c=mix(vec3(1.),c,smoothstep(1.,2.,w)); }
  c=pow(c,vec3(1./2.2)); c+=(hash(scr*uRes+uTime)-.5)/255.;
  frag=vec4(c*uFade,uFade); }`;

export interface PhotoLensState {
  /** Pointer in 0-1 stage space, y up. */
  lens: [number, number];
  lensRadius: number;
  lensOn: boolean;
  thermalAll: boolean;
  serveC: number;
  ambientC: number;
  /** 0-1 split position; left shows serveC, right shows serveBC. Null disables. */
  split: number | null;
  serveBC: number;
  light: number;
  steam: number;
  relief: number;
}

export interface PhotoLensOptions {
  photoUrl: string;
  mapUrl: string;
  focal: [number, number];
  tier: GpuTier;
  zoom?: number;
  still?: boolean;
  /** Aborting it frees the graphics card, whether the lens is running or still loading. */
  signal: AbortSignal;
  onLost: () => void;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${url}`));
    img.src = url;
  });
}

/** Asking for the result before it is there would freeze the page for half a second, so look in on it instead. */
async function link(gl: WebGL2RenderingContext, vs: string, fs: string): Promise<WebGLProgram> {
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const prog = gl.createProgram()!;
  const shaders = ([
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const).map(([type, src]) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(prog, s);
    return s;
  });
  gl.linkProgram(prog);
  while (parallel && !gl.isContextLost() && !gl.getProgramParameter(prog, parallel.COMPLETION_STATUS_KHR)) {
    await new Promise((r) => setTimeout(r, 16));
  }
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = shaders.map((s) => gl.getShaderInfoLog(s)).join("\n");
    throw new Error(`Photo lens shader failed: ${log}`);
  }
  shaders.forEach((s) => gl.deleteShader(s));
  return prog;
}

export class PhotoLensRenderer {
  readonly canvas: HTMLCanvasElement;
  state: PhotoLensState;
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private raf = 0;
  private last = 0;
  private start = performance.now();
  private running = false;
  private view = [0, 0];
  private lens: [number, number] = [0.5, 0.5];
  private mix = 0;
  private all = 0;
  private fade = 0;
  private light = 0;
  private serve = 0;
  private serveB = 0;
  private heat: ImageData | null = null;
  private photoSize: [number, number] = [1, 1];
  private governor;
  private opts: PhotoLensOptions;

  static async create(
    canvas: HTMLCanvasElement,
    opts: PhotoLensOptions,
    state: PhotoLensState
  ): Promise<PhotoLensRenderer> {
    const { tier, signal } = opts;
    signal.throwIfAborted();
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 is not available");
    // A lost context lets go of its shaders and textures too.
    signal.addEventListener("abort", () => gl.getExtension("WEBGL_lose_context")?.loseContext());
    const steps = tier === "ultra" ? 56 : tier === "high" ? 36 : 18;
    const bokeh = tier === "ultra" ? 28 : tier === "high" ? 12 : 0;
    const defs = `#define STEPS ${steps}\n#define BOKEH ${bokeh}\n#define OCT ${tier === "low" ? 3 : 5}\n`;
    const [prog, photo, map] = await Promise.all([
      link(gl, VERT, FRAG.replace("precision highp float;", `precision highp float;\n${defs}`)),
      loadImage(opts.photoUrl),
      loadImage(opts.mapUrl),
    ]);
    await Promise.all([photo.decode().catch(() => {}), map.decode().catch(() => {})]);
    signal.throwIfAborted();
    return new PhotoLensRenderer(canvas, gl, prog, opts, state, photo, map);
  }

  private constructor(
    canvas: HTMLCanvasElement,
    gl: WebGL2RenderingContext,
    prog: WebGLProgram,
    opts: PhotoLensOptions,
    state: PhotoLensState,
    photo: HTMLImageElement,
    map: HTMLImageElement
  ) {
    this.canvas = canvas;
    this.gl = gl;
    this.prog = prog;
    this.opts = opts;
    this.state = state;
    this.lens = [...state.lens];
    this.serve = state.serveC;
    this.serveB = state.serveBC;

    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(this.prog, "p");
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);

    this.photoSize = [photo.naturalWidth, photo.naturalHeight];
    this.texture(0, photo, true);
    this.texture(1, map, false);
    gl.uniform1i(this.u("uPhoto"), 0);
    gl.uniform1i(this.u("uMap"), 1);
    gl.uniform3fv(this.u("uRamp"), THERMAL_STOPS.flatMap((c) => c.map((v) => v / 255)));

    const probe = document.createElement("canvas");
    const tile = Math.round(map.naturalWidth / 3);
    probe.width = 192;
    probe.height = Math.round((192 * map.naturalHeight) / tile);
    const ctx = probe.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(map, tile * 2, 0, tile, map.naturalHeight, 0, 0, probe.width, probe.height);
      this.heat = ctx.getImageData(0, 0, probe.width, probe.height);
    }

    const { tier } = opts;
    const dpr = window.devicePixelRatio || 1;
    const max = Math.min(dpr, tier === "ultra" ? 2 : tier === "high" ? 1.5 : 1.25);
    this.governor = createResolutionGovernor(max, 0.6, max, () => this.resize());
    canvas.addEventListener("webglcontextlost", this.onLost);
    opts.signal.addEventListener("abort", () => this.stop());
    this.resize();
  }

  private onLost = (e: Event) => {
    e.preventDefault();
    this.stop();
    if (!this.opts.signal.aborted) this.opts.onLost();
  };

  private u(name: string) {
    if (!(name in this.loc)) this.loc[name] = this.gl.getUniformLocation(this.prog, name);
    return this.loc[name];
  }

  private texture(unit: number, img: HTMLImageElement, mip: boolean) {
    const { gl } = this;
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, mip ? gl.RGBA8 : gl.R8, mip ? gl.RGBA : gl.RED, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mip) {
      gl.generateMipmap(gl.TEXTURE_2D);
      const ext = gl.getExtension("EXT_texture_filter_anisotropic");
      if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    }
  }

  private coverUv(x: number, y: number): [number, number] {
    const a = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    const b = this.photoSize[0] / this.photoSize[1];
    const zoom = this.opts.zoom ?? 1.045;
    const s = (a > b ? [1, b / a] : [a / b, 1]).map((v) => v / zoom);
    const f = this.opts.focal;
    return [(1 - s[0]) * f[0] + x * s[0], (1 - s[1]) * f[1] + y * s[1]];
  }

  /** Modelled temperature under a stage point, for the readout. */
  temperatureAt(x: number, y: number, serveC = this.state.serveC): number {
    if (!this.heat) return serveC;
    const [u, v] = this.coverUv(x, y);
    const px = Math.min(this.heat.width - 1, Math.max(0, Math.round(u * this.heat.width)));
    const py = Math.min(this.heat.height - 1, Math.max(0, Math.round((1 - v) * this.heat.height)));
    const h = this.heat.data[(py * this.heat.width + px) * 4] / 255;
    return this.state.ambientC + (serveC - this.state.ambientC) * h;
  }

  resize() {
    const s = this.governor.scale;
    const w = Math.max(2, Math.round(this.canvas.clientWidth * s));
    const h = Math.max(2, Math.round(this.canvas.clientHeight * s));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (!this.running) this.draw(0);
  }

  run() {
    if (this.running || this.opts.signal.aborted) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      const dt = now - this.last;
      this.last = now;
      this.governor.sample(dt);
      this.draw(Math.min(0.05, dt / 1000));
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /** Jump to the target state and draw one frame (reduced motion). */
  settle() {
    const s = this.state;
    this.lens = [...s.lens];
    this.view = [0, 0];
    this.mix = s.lensOn ? 1 : 0;
    this.all = s.thermalAll ? 1 : 0;
    this.light = s.light;
    this.serve = s.serveC;
    this.serveB = s.serveBC;
    this.fade = 1;
    this.draw(0);
  }

  private draw(dt: number) {
    if (this.opts.signal.aborted) return;
    const { gl, state: s } = this;
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    const k = ease(9);
    this.lens[0] += (s.lens[0] - this.lens[0]) * k;
    this.lens[1] += (s.lens[1] - this.lens[1]) * k;
    const v = ease(4);
    this.view[0] += ((s.lens[0] - 0.5) * 2 - this.view[0]) * v;
    this.view[1] += ((s.lens[1] - 0.5) * 2 - this.view[1]) * v;
    this.mix += ((s.lensOn ? 1 : 0) - this.mix) * ease(7);
    this.all += ((s.thermalAll ? 1 : 0) - this.all) * ease(5);
    this.light += (s.light - this.light) * ease(4);
    this.serve += (s.serveC - this.serve) * ease(10);
    this.serveB += (s.serveBC - this.serveB) * ease(10);
    this.fade = Math.min(1, this.fade + dt * 1.8);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const f1 = (n: string, x: number) => gl.uniform1f(this.u(n), x);
    gl.uniform2f(this.u("uRes"), this.canvas.width, this.canvas.height);
    gl.uniform2f(this.u("uPhotoSize"), this.photoSize[0], this.photoSize[1]);
    gl.uniform2f(this.u("uFocal"), this.opts.focal[0], this.opts.focal[1]);
    gl.uniform2f(this.u("uView"), this.view[0], this.view[1]);
    gl.uniform2f(this.u("uLens"), this.lens[0], this.lens[1]);
    f1("uTime", this.opts.still ? 8 : (performance.now() - this.start) / 1000);
    f1("uLensR", s.lensRadius);
    f1("uLensMix", this.mix);
    f1("uThermalAll", this.all);
    f1("uRelief", s.relief);
    f1("uSteam", s.steam);
    f1("uLight", this.light);
    f1("uServe", this.serve);
    f1("uServeB", this.serveB);
    f1("uAmbient", s.ambientC);
    f1("uSplit", s.split ?? -1);
    f1("uFade", this.fade);
    f1("uZoom", this.opts.zoom ?? 1.045);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
