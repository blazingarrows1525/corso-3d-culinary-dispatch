import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "@/vendor/three-gtao/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { Earcut } from "three/src/extras/Earcut.js";
import { breathe, createResolutionGovernor, type GpuTier } from "@/lib/gpu-runtime";
import {
  StreetRouter,
  sampleRoute,
  sunPosition,
  toLocal,
  type CityRoute,
  type StreetGraph,
  rideFraction,
} from "@/lib/city/geo";
import { thermalRgb } from "@/lib/thermal";
import { warmUpScene, warmUpSky } from "@/lib/three-warmup";
import type { CityMeshMessage } from "./city.worker";

export interface CityPin {
  id: string;
  lat: number;
  lng: number;
  label: string;
  photo?: string;
  tone?: "kitchen" | "door";
}

export interface CityWeather {
  rainMm: number;
  snowCm: number;
  cloudPct: number;
  windDeg: number;
}

export type CityCamera = "orbit" | "overview" | "follow" | "door" | "journey";

const U = 0.1; // world units per metre
const v3 = (x: number, up: number, y: number) => new THREE.Vector3(x * U, up * U, -y * U);

const SKY_GLSL = /* glsl */ `
uniform vec3 uSun; uniform float uCloud; uniform float uClock;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
vec3 skyColor(vec3 d){
  float s=uSun.y; float day=smoothstep(-.10,.22,s); float dusk=exp(-pow((s+.015)/.13,2.)); float up=max(d.y,0.);
  vec3 zen=mix(vec3(.006,.011,.026),vec3(.15,.29,.52),day); vec3 hor=mix(vec3(.030,.042,.075),vec3(.60,.73,.88),day);
  float az=max(dot(normalize(vec3(d.x,0.,d.z)+1e-5),normalize(vec3(uSun.x,0.,uSun.z)+1e-5)),0.);
  hor=mix(hor,vec3(1.05,.42,.16)*(.35+.9*pow(az,2.5)),dusk*.85); zen=mix(zen,vec3(.10,.10,.24),dusk*.6);
  vec3 c=mix(hor,zen,1.-exp(-up*4.2));
  float sd=max(dot(d,uSun),0.); c+=vec3(1.,.80,.55)*pow(sd,900.)*14.*step(-.02,s)+vec3(1.,.62,.34)*pow(sd,12.)*.35*(dusk+day*.35);
  if(d.y>.01){ vec2 q=d.xz/(d.y+.14)*1.5+uClock*.004; float n=fb(q+fb(q*1.7)*.7); float cov=smoothstep(.78-uCloud*.62,1.02-uCloud*.40,n)*smoothstep(.01,.16,d.y);
    vec3 cc=mix(vec3(.028,.034,.052),vec3(.93,.95,.98),day); cc=mix(cc,vec3(1.1,.50,.27)*(.45+.7*az),dusk*.75); c=mix(c,cc,cov*(.55+.4*uCloud));
    float star=step(.9975,h21(floor(d.xz/(d.y+.2)*260.)))*(1.-day)*(1.-dusk)*(1.-cov); c+=star*.5; }
  return c; }`;

function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    mats.forEach((x) => x.dispose());
  });
}

/** One bough drawn as white on black: bare twigs in winter, leaves along them for the rest of the year. */
function boughMask(leafy: boolean): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const g = canvas.getContext("2d")!;
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = g.fillStyle = "#fff";
  g.lineCap = "round";
  let seed = 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const grow = (x: number, y: number, angle: number, length: number, width: number) => {
    const [x2, y2] = [x + Math.cos(angle) * length, y - Math.sin(angle) * length];
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x2, y2);
    g.stroke();
    for (let i = 0; leafy && width < 5 && i < 5; i++) {
      g.beginPath();
      g.ellipse(x2 + (rnd() - 0.5) * 46, y2 + (rnd() - 0.5) * 46, 5 + rnd() * 6, 3 + rnd() * 3, rnd() * 3.1, 0, 7);
      g.fill();
    }
    if (width < 1.5) return;
    const forks = rnd() < 0.45 ? 3 : 2;
    for (let i = 0; i < forks; i++) grow(x2, y2, angle + (i - (forks - 1) / 2) * 0.72 + (rnd() - 0.5) * 0.5, length * (0.7 + rnd() * 0.2), width * 0.66);
  };
  grow(256, 512, Math.PI / 2, 104, 13);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

/** A crown made of boughs: flat cards that fan out from the trunk, the same bough seen from many sides. */
function crownGeometry(): THREE.BufferGeometry {
  const [pos, nor, uv, idx]: number[][] = [[], [], [], []];
  const up = new THREE.Vector3(0, 1, 0);
  const middle = new THREE.Vector3(0, 0.8, 0);
  const cards = 18;
  for (let i = 0; i < cards; i++) {
    const turn = i * 2.4;
    const rise = 0.35 + 1.1 * ((i * 0.618) % 1);
    const out = new THREE.Vector3(Math.cos(turn) * Math.cos(rise), Math.sin(rise), Math.sin(turn) * Math.cos(rise));
    const side = new THREE.Vector3().crossVectors(out, up).normalize().applyAxisAngle(out, i * 1.7);
    const foot = new THREE.Vector3(0, 0.4 + (0.34 * i) / cards, 0);
    idx.push(...[0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const p = foot.clone().addScaledVector(out, v * 0.52).addScaledVector(side, (u - 0.5) * 0.5);
      pos.push(...p.toArray());
      uv.push(u, v);
      nor.push(...p.sub(middle).normalize().toArray());
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  return geometry;
}

export interface CitySceneOptions {
  tier: GpuTier;
  still: boolean;
  /** The middle of the detailed area, metres from the origin, and how far it reaches. The rest of the city is plainer. */
  focus: { x: number; y: number };
  radius: number;
  onFrameProgress?: (p: { t: number }) => void;
  onLost?: () => void;
}

export class CityScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  router: StreetRouter | null = null;
  route: CityRoute | null = null;

  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private gtao: GTAOPass | null = null;
  private sun = new THREE.DirectionalLight(0xffffff, 3);
  private hemi = new THREE.HemisphereLight(0xbfd4ff, 0x3a3630, 0.4);
  private skyMat: THREE.ShaderMaterial;
  private pmrem: THREE.PMREMGenerator;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private shared = {
    uNight: { value: 0 },
    uClock: { value: 0 },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uCloud: { value: 0.2 },
    uWet: { value: 0 },
    uSnow: { value: 0 },
  };
  private routeGroup = new THREE.Group();
  private routeMat: THREE.ShaderMaterial | null = null;
  private beacon = new THREE.Group();
  private pins: Array<{ el: HTMLElement; at: THREE.Vector3; tone: CityPin["tone"] }> = [];
  private courierEl: HTMLElement;
  private overlay: HTMLDivElement;
  private cars: {
    mesh: THREE.InstancedMesh;
    from: Int32Array;
    to: Int32Array;
    t: Float32Array;
    speed: Float32Array;
  } | null = null;
  private rain: THREE.LineSegments | THREE.Points | null = null;
  private worker: Worker | null = null;
  private raf = 0;
  private running = false;
  private disposed = false;
  private wholeRoute: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  private ready = false;
  private last = 0;
  private mode: CityCamera = "orbit";
  private progress = 0;
  private shown = 0;
  private journey = 0;
  private journeyShown = 0;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private snapCamera = true;
  private governor;
  private onOrbit: (() => void) | null = null;

  constructor(
    private container: HTMLElement,
    private opts: CitySceneOptions
  ) {
    const { tier } = opts;
    this.renderer = new THREE.WebGLRenderer({
      antialias: tier === "low",
      powerPreference: "high-performance",
    });
    const r = this.renderer;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.15;
    r.shadowMap.enabled = tier !== "low";
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    r.domElement.className = "city-canvas";
    r.domElement.setAttribute("aria-hidden", "true");
    container.appendChild(r.domElement);
    r.domElement.addEventListener("webglcontextlost", this.handleLost);

    this.overlay = document.createElement("div");
    this.overlay.className = "city-overlay";
    this.overlay.setAttribute("aria-hidden", "true");
    container.appendChild(this.overlay);
    this.courierEl = document.createElement("div");
    this.courierEl.className = "city-courier";
    this.overlay.appendChild(this.courierEl);

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.4, 1400);
    const c = v3(opts.focus.x, 0, opts.focus.y);
    this.camera.position.set(c.x + 60, 85, c.z + 120);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 330;
    this.controls.enableZoom = false; // the page owns the wheel; zoom is on buttons and pinch
    this.controls.touches = { ONE: null as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_ROTATE };
    r.domElement.style.touchAction = "pan-y";
    this.controls.target.copy(c);
    this.controls.addEventListener("start", () => {
      if (this.mode !== "journey") {
        this.mode = "orbit";
        this.onOrbit?.();
      }
    });

    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { uSun: this.shared.uSun, uCloud: this.shared.uCloud, uClock: this.shared.uClock },
      vertexShader: `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`,
      fragmentShader: `${SKY_GLSL} varying vec3 vD; void main(){ gl_FragColor=vec4(skyColor(normalize(vD)),1.); #include <tonemapping_fragment>\n#include <colorspace_fragment>\n }`.replace(
        "#include <tonemapping_fragment>",
        "\n#include <tonemapping_fragment>"
      ),
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), this.skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    sky.name = "sky";
    this.scene.add(sky);
    this.scene.fog = new THREE.FogExp2(0x8899aa, 0.0024);
    this.pmrem = new THREE.PMREMGenerator(r);

    const s = this.sun;
    s.castShadow = r.shadowMap.enabled;
    const map = tier === "ultra" ? 4096 : 2048;
    s.shadow.mapSize.set(map, map);
    s.shadow.bias = -0.0006;
    s.shadow.normalBias = 0.06;
    this.scene.add(s, s.target, this.hemi, this.routeGroup, this.beacon);

    if (tier !== "low") {
      const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(r, target);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      if (tier === "ultra") {
        this.gtao = new GTAOPass(this.scene, this.camera, 4, 4);
        this.gtao.updateGtaoMaterial({ radius: 1.1, distanceExponent: 1.4, thickness: 2, scale: 1.25, samples: 16 });
        this.gtao.blendIntensity = 0.9;
        this.composer.addPass(this.gtao);
      }
      this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.5, 0.55, 0.9);
      this.composer.addPass(this.bloom);
      const output = new OutputPass();
      // It would choose these on the first frame. Chosen now, its shader is built early with the others.
      output.material.defines = { SRGB_TRANSFER: "", ACES_FILMIC_TONE_MAPPING: "" };
      this.composer.addPass(output);
    }

    const dpr = window.devicePixelRatio || 1;
    const max = Math.min(dpr, tier === "ultra" ? 2 : tier === "high" ? 1.5 : 1.2);
    this.governor = createResolutionGovernor(Math.min(max, 1.5), 0.6, max, () => this.resize());
    this.resize();
  }

  private handleLost = (e: Event) => {
    e.preventDefault();
    this.stop();
    if (!this.disposed) this.opts.onLost?.();
  };

  // ------------------------------------------------------------------ loading

  async load(): Promise<void> {
    const json = async <T,>(u: string): Promise<T> => {
      const res = await fetch(u);
      if (!res.ok) throw new Error(`${u} ${res.status}`);
      return (await res.json()) as T;
    };
    const [graph, shore, parks, mesh] = await Promise.all([
      json<StreetGraph>("/city/streets.json"),
      json<number[]>("/city/shore.json"),
      json<Array<{ name: string; ring: number[] }>>("/city/parks.json"),
      this.loadBuildings(),
      warmUpSky(this.renderer, this.pmrem, this.skyMat),
    ]);
    if (this.disposed) return;
    this.router = new StreetRouter(graph);
    for (const add of [
      () => this.addGround(shore, parks),
      () => this.addStreets(graph),
      () => this.addBuildings(mesh),
      () => this.addTowers(mesh.towers),
      () => this.addTrees(parks, graph),
      () => this.addStreetLife(graph),
      () => (this.opts.tier !== "low" || !this.opts.still) && this.addCars(),
    ]) {
      add();
      await breathe();
      if (this.disposed) return;
    }
  }

  /** Sets the light and builds the shaders for it. Nothing is drawn before this is done. */
  async prepare(date: Date, weather: CityWeather): Promise<void> {
    this.setEnvironment(date, weather);
    await breathe();
    await warmUpScene(this.renderer, this.scene, this.camera, this.composer);
    if (this.disposed) return;
    this.ready = true;
    this.invalidate();
  }

  private loadBuildings(): Promise<CityMeshMessage> {
    return new Promise((resolve, reject) => {
      const w = new Worker(new URL("./city.worker.ts", import.meta.url), { type: "module" });
      this.worker = w;
      w.onmessage = (e: MessageEvent<CityMeshMessage | { error: string }>) => {
        w.terminate();
        this.worker = null;
        if ("error" in e.data) reject(new Error(e.data.error));
        else resolve(e.data);
      };
      w.onerror = () => {
        w.terminate();
        reject(new Error("city worker failed"));
      };
      w.postMessage({
        url: new URL("/city/buildings.bin", location.origin).href,
        centre: [this.opts.focus.x, this.opts.focus.y],
        radius: this.opts.radius,
      });
    });
  }

  private addBuildings(m: CityMeshMessage) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(m.position, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(m.normal, 4, true));
    g.setAttribute("aWall", new THREE.BufferAttribute(m.wall, 3));
    g.setAttribute("aInfo", new THREE.BufferAttribute(m.info, 2));
    g.setIndex(new THREE.BufferAttribute(m.index, 1));
    g.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uNight: this.shared.uNight, uSnow: this.shared.uSnow, uWet: this.shared.uWet });
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec3 aWall; attribute vec2 aInfo; varying vec3 vWall; flat varying vec2 vInfo; varying vec3 vWP; varying vec3 vWN;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWall=aWall; vInfo=aInfo; vWP=(modelMatrix*vec4(position,1.)).xyz; vWN=normal;");
      sh.fragmentShader = sh.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
varying vec3 vWall; flat varying vec2 vInfo; varying vec3 vWP; varying vec3 vWN; uniform float uNight,uSnow,uWet;
float cH(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float cN(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(cH(i),cH(i+vec2(1,0)),f.x),mix(cH(i+vec2(0,1)),cH(i+vec2(1,1)),f.x),f.y); }

// Interior mapping: trace the view ray into a box behind each window.
vec3 room(vec2 f, vec2 size, vec2 id, float seed, vec3 lamp){
  vec3 V=normalize(vWP-cameraPosition); vec3 N=normalize(vWN); vec3 T=normalize(vec3(-N.z,0.,N.x)); vec3 d=vec3(dot(V,T),V.y,max(-dot(V,N),.02));
  float depth=mix(2.6,5.,cH(id+seed*3.)); vec3 o=vec3(f*size,0.); vec3 inv=1./d; vec3 lo=(vec3(0.)-o)*inv, hi=(vec3(size,depth)-o)*inv; vec3 m=max(lo,hi); float t=min(m.x,min(m.y,m.z)); vec3 h=o+d*t;
  vec3 wall=mix(vec3(.62,.52,.42),vec3(.72,.70,.66),cH(id*2.3+seed)); vec3 c=wall; float fall=1.-.62*clamp(h.z/depth,0.,1.);
  if(t==m.y) c=d.y<0.?vec3(.26,.17,.11):vec3(.80,.76,.70);
  if(t==m.z){ float fx=h.x/size.x; float art=step(.30,fx)*step(fx,.62)*step(.45,h.y/size.y)*step(h.y/size.y,.80); c=mix(c,mix(vec3(.10,.16,.22),vec3(.5,.2,.1),cH(id+7.)),art*step(.4,cH(id+2.))); c*=mix(1.,.35,step(h.y/size.y,.30)*step(.35,cH(id+4.))); }
  float glow=1./(1.+2.2*distance(h.xy/size,vec2(.5,.86))); return c*lamp*fall*(.45+1.5*glow); }
vec3 facade; vec3 inside; float winMask; float litAmt; vec3 litCol; float shop;`
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
{ float seed=vInfo.x, H=vInfo.y; float k=fract(seed*17.31); bool glass=(H>58.&&k>.42)||k>.93;
  vec3 brick=mix(vec3(.30,.115,.075),vec3(.46,.23,.15),fract(seed*7.7)); vec3 stone=mix(vec3(.56,.49,.39),vec3(.72,.66,.56),fract(seed*5.3)); vec3 grey=mix(vec3(.33,.33,.34),vec3(.58,.57,.55),fract(seed*3.9));
  facade=k<.46?brick:(k<.72?stone:grey); if(glass) facade=mix(vec3(.10,.14,.17),vec3(.22,.27,.30),fract(seed*9.1));
  inside=vec3(0.); winMask=0.; litAmt=0.; litCol=vec3(1.); shop=0.;
  if(vWall.z<.5){ float bay=glass?1.6:mix(1.9,2.9,fract(seed*23.)); float fl=glass?3.9:mix(3.1,3.7,fract(seed*31.));
    vec2 q=vec2(vWall.x/bay,(vWall.y-4.6)/fl); vec2 id=floor(q), f=fract(q); vec2 w=fwidth(q); float lod=smoothstep(.28,1.1,max(w.x,w.y));
    vec2 lo=glass?vec2(.05,.10):vec2(.29,.26), hi=glass?vec2(.95,.93):vec2(.71,.78);
    vec2 a=smoothstep(lo-w,lo+w,f)*(1.-smoothstep(hi-w,hi+w,f)); float cover=(hi.x-lo.x)*(hi.y-lo.y);
    float up=step(4.6,vWall.y)*step(vWall.y,H-1.2); winMask=mix(a.x*a.y,cover,lod)*up;
    if(!glass){ float sill=smoothstep(lo.y-.10,lo.y-.06,f.y)*(1.-smoothstep(lo.y-.02,lo.y,f.y))*step(lo.x-.05,f.x)*step(f.x,hi.x+.05); facade=mix(facade,facade*1.45+.05,sill*(1.-lod)*.7*up);
      facade*=.90+.2*cN(vWall.xy*vec2(1.7,5.));
      if(k<.46){ vec2 bq=vWall.xy/vec2(.22,.075); bq.x+=.5*mod(floor(bq.y),2.); vec2 bw=fwidth(bq); float bl=1.-smoothstep(.25,.9,max(bw.x,bw.y)); vec2 bf=fract(bq); float mortar=1.-smoothstep(vec2(.05),vec2(.05)+bw+.02,bf).x*smoothstep(.10,.12+bw.y,bf.y); facade*=mix(1.,.80+.4*cH(floor(bq)),bl); facade=mix(facade,vec3(.50,.46,.41),mortar*bl*.7); }
      float frame=(smoothstep(lo.x-.035,lo.x-.03,f.x)*(1.-smoothstep(hi.x+.03,hi.x+.035,f.x))*smoothstep(lo.y-.03,lo.y-.025,f.y)*(1.-smoothstep(hi.y+.05,hi.y+.055,f.y))-a.x*a.y)*(1.-lod)*up; facade=mix(facade,k<.46?vec3(.60,.55,.47):facade*1.25,clamp(frame,0.,1.)*.8);
      float mid=(1.-smoothstep(.012,.02+w.y,abs(f.y-(lo.y+hi.y)*.5)))*(1.-lod); winMask*=1.-mid*.85; float band=smoothstep(.0,.04,fract(vWall.y/(fl*5.)))*1.; facade*=mix(1.14,1.,band); }
    float occ=cH(id+seed*91.); float p=mix(.10,.34,fract(seed*13.)); float on=step(1.-p,occ); float c5=smoothstep(.28,1.1,max(w.x,w.y)/5.); float on5=mix(step(1.-p,cH(floor(q/5.)+seed*17.)),p,c5); on=mix(on,on5*.85,lod);
    litAmt=on*winMask*uNight; if(lod<.5) inside=room(clamp((f-lo)/(hi-lo),0.,1.),vec2(bay,fl)*(hi-lo),id,seed,vec3(1.)); float tone=cH(id*1.7+seed*37.); litCol=mix(vec3(1.,.60,.26),vec3(1.,.84,.60),tone); if(tone>.90) litCol=vec3(.62,.80,1.); float blind=mix(.55,1.,step(cH(id+8.)*.7,1.-f.y)); litCol*=mix((.16+.62*cH(id+3.))*blind,mix(.72,.42,c5),lod); if(lod<.5){ litCol*=mix(inside*1.5,vec3(1.),smoothstep(.1,.5,lod)); }
    float s=step(vWall.y,4.2)*step(.5,vWall.y); vec2 sq=vec2(vWall.x/5.2,vWall.y/4.2); vec2 sid=floor(sq); vec2 sf=fract(sq); vec2 sw=fwidth(sq);
    float open=step(.38,cH(sid+seed*53.)); shop=s*open*smoothstep(.07-sw.x,.07+sw.x,sf.x)*(1.-smoothstep(.93-sw.x,.93+sw.x,sf.x))*smoothstep(.10,.14,sf.y)*(1.-smoothstep(.70,.74,sf.y));
    vec3 awn=mix(vec3(.24,.04,.04),vec3(.03,.14,.11),step(.5,cH(sid+seed*11.))); facade=mix(facade,awn,s*open*step(.74,sf.y)*step(sf.y,.95)*(1.-smoothstep(.2,.8,sw.x)));
    vec3 pane=mix(vec3(.030,.040,.050),vec3(.09,.10,.11),cH(id+seed)); pane=mix(pane,inside*.16,.6*(1.-uNight)*step(vWall.y,H)); facade=mix(facade,pane,max(winMask,shop));
    facade*=mix(.50,1.,smoothstep(-3.,26.,vWall.y)); }
  else { facade=mix(vec3(.17,.17,.17),vec3(.36,.35,.33),fract(seed*41.)); facade*=.82+.36*cN(vWall.xy*.7); facade=mix(facade,vec3(.90,.92,.95),uSnow*smoothstep(.2,.6,cN(vWall.xy*.23)+.25)); }
  diffuseColor.rgb=facade; }`
        )
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.07,max(winMask,shop));\nif(vWall.z>.5) roughnessFactor=mix(roughnessFactor,.22,uWet);")
        .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor=mix(metalnessFactor,.55,winMask*(1.-uNight*.4));")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance+=litCol*litAmt*1.15+vec3(1.,.70,.40)*shop*uNight*(.35+.75*cH(floor(vec2(vWall.x/5.2,1.))+vInfo.x*53.))*(.5+.8*smoothstep(3.2,1.,abs(vWall.y-2.6)));");
    };
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = "buildings";
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  private flat(ring: number[], y: number, mat: THREE.Material, holes?: number[]) {
    const tri = Earcut.triangulate(ring, holes);
    const p = new Float32Array((ring.length / 2) * 3);
    for (let i = 0; i < ring.length / 2; i++) p.set([ring[i * 2] * U, y, -ring[i * 2 + 1] * U], i * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setIndex(tri);
    g.computeVertexNormals();
    const n = g.getAttribute("normal");
    if (n.getY(0) < 0) {
      for (let i = 0; i < tri.length; i += 3) [tri[i + 1], tri[i + 2]] = [tri[i + 2], tri[i + 1]];
      g.setIndex(tri);
      g.computeVertexNormals();
    }
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    return m;
  }

  private addGround(shore: number[], parks: Array<{ ring: number[] }>) {
    const pave = new THREE.MeshStandardMaterial({ color: 0x77756f, roughness: 0.94 });
    pave.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uSnow: this.shared.uSnow, uWet: this.shared.uWet });
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vG;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvG=position.xz*10.;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vG; uniform float uSnow,uWet; float gH(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);} float gN(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(gH(i),gH(i+vec2(1,0)),f.x),mix(gH(i+vec2(0,1)),gH(i+vec2(1,1)),f.x),f.y);}")
        .replace("#include <color_fragment>", "#include <color_fragment>\n{ vec2 s=vG/1.5; vec2 w=fwidth(s); vec2 j=smoothstep(vec2(0.),w+.03,fract(s)); float lod=smoothstep(.3,1.,max(w.x,w.y)); diffuseColor.rgb*=mix(.72+.28*j.x*j.y,.95,lod)*(.82+.3*gN(vG*.35)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.88,.91,.95),uSnow*smoothstep(.35,.7,gN(vG*.08)+.2)); diffuseColor.rgb*=1.-.35*uWet; }")
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.3,uWet);");
    };
    this.scene.add(this.flat(shore, 0, pave));

    const lawn = new THREE.MeshStandardMaterial({ color: 0x46522f, roughness: 1 });
    for (const p of parks) this.scene.add(this.flat(p.ring, 0.035, lawn));

    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(1800, 1800),
      new THREE.ShaderMaterial({
        fog: true,
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]),
        vertexShader: `varying vec3 vW;\n#include <fog_pars_vertex>\nvoid main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vec4 mvPosition=viewMatrix*w; gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}`,
        fragmentShader: `${SKY_GLSL} varying vec3 vW; uniform float uNight;\n#include <fog_pars_fragment>\nvoid main(){ vec2 p=vW.xz*.55; float t=uClock; float e=.05;
          float a=fb(p+vec2(t*.10,t*.06)), b=fb(p+vec2(e+t*.10,t*.06)), c=fb(p+vec2(t*.10,e+t*.06)); vec3 V=normalize(cameraPosition-vW); float dist=length(cameraPosition-vW); float amp=.9/(1.+dist*.010);
          vec3 n=normalize(vec3((a-b)*amp/e*.16,1.,(a-c)*amp/e*.16)); float f=.03+.97*pow(1.-max(dot(n,V),0.),5.); vec3 R=reflect(-V,n); R.y=abs(R.y)+.02;
          vec3 col=mix(vec3(.010,.022,.028),skyColor(normalize(R)),f); vec3 H=normalize(V+uSun); col+=vec3(1.,.72,.45)*pow(max(dot(n,H),0.),420.)*5.*step(0.,uSun.y);
          col+=vec3(1.,.62,.32)*uNight*.035*f*smoothstep(.35,.9,a);
          gl_FragColor=vec4(col,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n#include <fog_fragment>\n}`,
      })
    );
    const wm = water.material as THREE.ShaderMaterial;
    Object.assign(wm.uniforms, {
      uSun: this.shared.uSun,
      uCloud: this.shared.uCloud,
      uClock: this.shared.uClock,
      uNight: this.shared.uNight,
    });
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.35;
    this.scene.add(water);
  }

  private addStreets(graph: StreetGraph) {
    const width = [7, 8.5, 10, 13, 17];
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const e = graph.edges;
    const n = graph.nodes;
    const seen = new Set<string>();
    for (let i = 0; i < e.length; i += 5) {
      const [a, b, rank, one] = [e[i], e[i + 1], e[i + 2], e[i + 3]];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ax = n[a * 2] / 10;
      const ay = n[a * 2 + 1] / 10;
      const bx = n[b * 2] / 10;
      const by = n[b * 2 + 1] / 10;
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.5) continue;
      const w = width[rank] / 2;
      const ux = (bx - ax) / len;
      const uy = (by - ay) / len;
      const [x0, y0, x1, y1] = [ax - ux * w * 0.6, ay - uy * w * 0.6, bx + ux * w * 0.6, by + uy * w * 0.6];
      const v = pos.length / 3;
      const y = 0.05 + rank * 0.004 + ((i / 5) % 6) * 0.0012;
      pos.push((x0 - uy * w) * U, y, -(y0 + ux * w) * U, (x0 + uy * w) * U, y, -(y0 - ux * w) * U, (x1 + uy * w) * U, y, -(y1 - ux * w) * U, (x1 - uy * w) * U, y, -(y1 + ux * w) * U);
      const code = rank + (one ? 0.5 : 0);
      uv.push(-w, 0, code, len, w, 0, code, len, w, len, code, len, -w, len, code, len);
      idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aRoad", new THREE.Float32BufferAttribute(uv, 4));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0x2b2c2e, roughness: 0.92 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uNight: this.shared.uNight, uSnow: this.shared.uSnow, uWet: this.shared.uWet });
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 aRoad; varying vec4 vRoad; varying vec2 vG;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvRoad=aRoad; vG=position.xz*10.;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec4 vRoad; varying vec2 vG; uniform float uNight,uSnow,uWet; float rH(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);} float rN(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(rH(i),rH(i+vec2(1,0)),f.x),mix(rH(i+vec2(0,1)),rH(i+vec2(1,1)),f.x),f.y);}")
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
{ float x=vRoad.x, l=vRoad.y, rank=floor(vRoad.z), L=vRoad.w; float w=fwidth(x)+.04; float hw=rank>3.5?8.5:(rank>2.5?6.5:(rank>1.5?5.:4.25));
  diffuseColor.rgb*=.80+.34*rN(vG*.5)+.10*rN(vG*4.); float clear=smoothstep(hw+1.,hw+4.,l)*(1.-smoothstep(L-hw-4.,L-hw-1.,l));
  float dash=step(.42,fract(l/9.)); float lane=0.; float step_=3.4; for(int i=-2;i<=2;i++){ float c=float(i)*step_; if(abs(c)<hw-1.5) lane=max(lane,1.-smoothstep(.07,.07+w,abs(x-c))); }
  float far=1.-smoothstep(.10,.42,w); float edge=1.-smoothstep(.06,.06+w,abs(abs(x)-(hw-.5))); vec3 paint=vec3(.80,.79,.74); diffuseColor.rgb=mix(diffuseColor.rgb,paint,(lane*dash+edge*.6)*clear*.75*far);
  float cw=(1.-smoothstep(hw+3.6,hw+3.8,min(l,L-l)))*smoothstep(hw+.6,hw+.8,min(l,L-l))*step(.5,fract(x/1.2))*step(abs(x),hw-.4); diffuseColor.rgb=mix(diffuseColor.rgb,paint,cw*.7*far);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.83,.88),uSnow*smoothstep(hw*.45,hw,abs(x))*.8); diffuseColor.rgb*=1.-.4*uWet; }`
        )
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.16+.3*rN(vG*.18),uWet);")
        .replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\n{ float s=fract(vRoad.y/27.)*27.-13.5; float hw=floor(vRoad.z)>2.5?6.5:4.; vec2 d1=vec2(s,vRoad.x-hw); vec2 d2=vec2(abs(s)-13.5,vRoad.x+hw); float p=exp(-dot(d1,d1)*.018)+exp(-dot(d2,d2)*.018); totalEmissiveRadiance+=vec3(1.,.66,.36)*p*uNight*mix(.10,.05,smoothstep(1.,8.,fwidth(vRoad.y))); }"
        );
    };
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    this.scene.add(m);
  }

  /** Cedar water tanks: the detail that says New York from any rooftop. */
  private addTowers(list: Float32Array) {
    const count = list.length / 4;
    if (!count) return;
    const tank = new THREE.CylinderGeometry(0.17, 0.17, 0.36, 14).translate(0, 0.42, 0);
    const cap = new THREE.ConeGeometry(0.19, 0.13, 14).translate(0, 0.665, 0);
    const legs = [
      [-0.1, -0.1],
      [0.1, -0.1],
      [0.1, 0.1],
      [-0.1, 0.1],
    ].map(([x, z]) => new THREE.BoxGeometry(0.022, 0.26, 0.022).translate(x, 0.12, z));
    const mk = (g: THREE.BufferGeometry, color: number) =>
      new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.9 }), count);
    const meshes = [mk(tank, 0x5d4632), mk(cap, 0x3b342d), ...legs.map((l) => mk(l, 0x2c2c2c))];
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      const s = list[i * 4 + 3];
      m.makeScale(s, s, s).setPosition(list[i * 4], list[i * 4 + 1], list[i * 4 + 2]);
      meshes.forEach((x) => x.setMatrixAt(i, m));
    }
    meshes.forEach((x) => {
      x.castShadow = true;
      this.scene.add(x);
    });
  }

  private addTrees(parks: Array<{ ring: number[] }>, graph: StreetGraph) {
    const spots: Array<[number, number, number]> = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const inside = (r: number[], x: number, y: number) => {
      let c = false;
      for (let i = 0, j = r.length / 2 - 1; i < r.length / 2; j = i++) {
        const [xi, yi, xj, yj] = [r[i * 2], r[i * 2 + 1], r[j * 2], r[j * 2 + 1]];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    for (const p of parks) {
      const xs = p.ring.filter((_, i) => i % 2 === 0);
      const ys = p.ring.filter((_, i) => i % 2 === 1);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const n = Math.min(260, ((x1 - x0) * (y1 - y0)) / 130);
      for (let i = 0; i < n; i++) {
        const x = x0 + rnd() * (x1 - x0);
        const y = y0 + rnd() * (y1 - y0);
        if (inside(p.ring, x, y)) spots.push([x, y, 0.75 + rnd() * 0.7]);
      }
    }
    // Kerbside trees on the quieter streets.
    this.eachKerb(graph, 13, (x, y, _h, rank) => {
      if (rank <= 2 && rnd() < 0.3) spots.push([x, y, 0.55 + rnd() * 0.45]);
    });
    if (!spots.length) return;
    const month = new Date().getMonth();
    const bare = month === 11 || month < 3;
    const [hue, sat, light] = bare ? [0.07, 0.16, 0.2] : month < 5 ? [0.23, 0.42, 0.36] : month < 9 ? [0.27, 0.4, 0.24] : [0.08, 0.62, 0.34];
    const alphaMap = boughMask(!bare);
    const boughs = new THREE.InstancedMesh(
      crownGeometry(),
      new THREE.MeshStandardMaterial({ alphaMap, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 1 }),
      spots.length
    );
    // Light it as one round crown. Shaded card by card, every other one would turn black.
    boughs.material.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        "#include <normal_fragment_begin>",
        "float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;"
      );
    };
    boughs.customDepthMaterial = new THREE.MeshDepthMaterial({ alphaMap, alphaTest: 0.3, side: THREE.DoubleSide });
    boughs.userData.noOcclusion = true;
    const trunk = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.016, 0.032, 0.78, 7).translate(0, 0.39, 0),
      new THREE.MeshStandardMaterial({ color: 0x40362d, roughness: 1 }),
      spots.length
    );
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    spots.forEach(([x, y, s], i) => {
      m.makeRotationY(s * 40).scale(new THREE.Vector3(s, s, s)).setPosition(x * U, 0.03, -y * U);
      boughs.setMatrixAt(i, m);
      trunk.setMatrixAt(i, m);
      boughs.setColorAt(i, c.setHSL(hue + (s % 0.05) - 0.025, sat, light + (s % 0.1) - 0.05));
    });
    boughs.castShadow = trunk.castShadow = true;
    this.scene.add(boughs, trunk);
  }

  /** Walks both kerbs of every street inside the loaded area. */
  private eachKerb(graph: StreetGraph, every: number, fn: (x: number, y: number, heading: number, rank: number) => void) {
    const half = [3.5, 4.25, 5, 6.5, 8.5];
    const { edges: e, nodes: n } = graph;
    const reach = Math.min(this.opts.radius, every < 10 ? 950 : 1500);
    for (let i = 0; i < e.length; i += 5) {
      const [ax, ay, bx, by] = [n[e[i] * 2] / 10, n[e[i] * 2 + 1] / 10, n[e[i + 1] * 2] / 10, n[e[i + 1] * 2 + 1] / 10];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 34 || Math.hypot((ax + bx) / 2 - this.opts.focus.x, (ay + by) / 2 - this.opts.focus.y) > reach) continue;
      const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
      const w = half[e[i + 2]];
      for (let d = 15; d < len - 15; d += every) {
        for (const s of [-1, 1]) fn(ax + ux * d - uy * (w + 1.5) * s, ay + uy * d + ux * (w + 1.5) * s, Math.atan2(uy, ux), e[i + 2]);
      }
    }
  }

  /** Lamp posts and parked cars: the clutter that makes a block read as a street. */
  private addStreetLife(graph: StreetGraph) {
    const lamps: number[][] = [];
    this.eachKerb(graph, 27, (x, y, h, r) => lamps.push([x, y, h, r]));
    const m = new THREE.Matrix4();
    if (lamps.length) {
      const pole = new THREE.CylinderGeometry(0.008, 0.013, 0.86, 7).translate(0, 0.43, 0);
      const arm = new THREE.CylinderGeometry(0.006, 0.006, 0.24, 6).rotateX(Math.PI / 2).translate(0, 0.86, 0.12);
      const head = new THREE.BoxGeometry(0.03, 0.014, 0.075).translate(0, 0.852, 0.25);
      const iron = new THREE.MeshStandardMaterial({ color: 0x2a2f31, roughness: 0.5, metalness: 0.6 });
      const glow = new THREE.MeshBasicMaterial({ color: 0xffffff });
      glow.onBeforeCompile = (sh) => {
        sh.uniforms.uNight = this.shared.uNight;
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uNight;").replace("#include <color_fragment>", "diffuseColor.rgb=mix(vec3(.45),vec3(4.2,2.7,1.45),uNight);");
      };
      const parts = [new THREE.InstancedMesh(pole, iron, lamps.length), new THREE.InstancedMesh(arm, iron, lamps.length), new THREE.InstancedMesh(head, glow, lamps.length)];
      lamps.forEach(([x, y, h], i) => {
        m.makeRotationY(h + (i % 2 ? 0 : Math.PI)).setPosition(x * U, 0.04, -y * U);
        parts.forEach((p) => p.setMatrixAt(i, m));
      });
      this.scene.add(...parts);
    }
    if (this.opts.tier === "low") return;
    const parked: Array<[number, number, number]> = [];
    let k = 0;
    this.eachKerb(graph, 6.1, (x, y, h, rank) => {
      k++;
      if (rank < 4 && (k * 7919) % 100 < 62) {
        const side = k % 2 ? 1 : -1;
        parked.push([x + Math.sin(h) * 2.6 * -side, y - Math.cos(h) * 2.6 * -side, h]);
      }
    });
    if (!parked.length) return;
    const { geometry, material } = this.carAssets(false);
    const mesh = new THREE.InstancedMesh(geometry, material, parked.length);
    const c = new THREE.Color();
    const paint = [0x1a1c1f, 0xd9dbdb, 0x7f868b, 0x24303b, 0x5e1b1b, 0xb8b4a9, 0x2d3a30, 0x101214];
    parked.forEach(([x, y, h], i) => {
      m.makeRotationY(h).setPosition(x * U, 0.06, -y * U);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.set(paint[(i * 13) % paint.length]));
    });
    mesh.castShadow = true;
    this.scene.add(mesh);
  }

  private carAssets(lit: boolean) {
    // A saloon silhouette extruded across its width, with glass, wheels and lamps in one geometry.
    const body = new THREE.Shape();
    body.moveTo(-0.23, 0.035);
    body.lineTo(-0.235, 0.085);
    body.quadraticCurveTo(-0.225, 0.102, -0.17, 0.104);
    body.lineTo(0.09, 0.1);
    body.quadraticCurveTo(0.21, 0.094, 0.23, 0.072);
    body.lineTo(0.232, 0.035);
    const cabin = new THREE.Shape();
    cabin.moveTo(-0.185, 0.1);
    cabin.quadraticCurveTo(-0.13, 0.148, -0.09, 0.149);
    cabin.lineTo(0.015, 0.148);
    cabin.quadraticCurveTo(0.06, 0.142, 0.115, 0.098);
    const ex = (sh: THREE.Shape, w: number, bevel: number) =>
      new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 3 }).translate(0, 0, -w / 2);
    const wheels = [-0.145, 0.15].map((x) => new THREE.CylinderGeometry(0.033, 0.033, 0.186, 9).rotateX(Math.PI / 2).translate(x, 0.033, 0));
    const roof = new THREE.BoxGeometry(0.1, 0.004, 0.125).translate(-0.037, 0.154, 0);
    const parts: Array<[THREE.BufferGeometry, number, number]> = [
      [ex(body, 0.158, 0.009), 0xffffff, 0],
      [ex(cabin, 0.132, 0.006), 0x0c1013, 0],
      [roof, 0xffffff, 0],
      ...wheels.map((w) => [w, 0x08090a, 0] as [THREE.BufferGeometry, number, number]),
      ...[-0.062, 0.062].map((z) => [new THREE.BoxGeometry(0.008, 0.016, 0.038).translate(0.239, 0.066, z), 0xfff2d8, 1] as [THREE.BufferGeometry, number, number]),
      ...[-0.066, 0.066].map((z) => [new THREE.BoxGeometry(0.008, 0.018, 0.032).translate(-0.243, 0.08, z), 0xff2a18, 1] as [THREE.BufferGeometry, number, number]),
    ];
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const lamp: number[] = [];
    const c = new THREE.Color();
    for (const [g, hex, l] of parts) {
      const ng = g.index ? g.toNonIndexed() : g;
      pos.push(...ng.getAttribute("position").array);
      nor.push(...ng.getAttribute("normal").array);
      c.set(hex);
      for (let i = 0; i < ng.getAttribute("position").count; i++) {
        col.push(c.r, c.g, c.b);
        lamp.push(l);
      }
      g.dispose();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    geometry.setAttribute("aLamp", new THREE.Float32BufferAttribute(lamp, 1));
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.45 });
    material.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = this.shared.uNight;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aLamp; varying float vLamp; varying vec3 vRaw;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLamp=aLamp; vRaw=color.rgb;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vLamp; varying vec3 vRaw; uniform float uNight;")
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vRaw*vLamp*${lit ? "(.25+uNight*7.)" : ".04"};`);
    };
    return { geometry, material };
  }

  private addCars() {
    const router = this.router;
    if (!router) return;
    const count = this.opts.tier === "ultra" ? 2200 : this.opts.tier === "high" ? 900 : 200;
    const { geometry, material } = this.carAssets(true);
    const c = new THREE.Color();
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    const from = new Int32Array(count);
    const to = new Int32Array(count);
    const t = new Float32Array(count);
    const speed = new Float32Array(count);
    const paint = [0xf2b705, 0xf2b705, 0x1b1d20, 0x1b1d20, 0xe7e7e4, 0x8d9296, 0x6d1a1a, 0x20324a];
    for (let i = 0; i < count; i++) {
      let a = 0;
      for (let k = 0; k < 40; k++) {
        a = Math.floor(Math.random() * router.count);
        const n = router.node(a);
        if (router.neighbours(a).length && Math.hypot(n.x - this.opts.focus.x, n.y - this.opts.focus.y) < this.opts.radius) break;
      }
      from[i] = a;
      to[i] = this.nextNode(a, -1);
      t[i] = Math.random();
      speed[i] = 6 + Math.random() * 6;
      mesh.setColorAt(i, c.set(paint[i % paint.length]));
    }
    this.cars = { mesh, from, to, t, speed };
    this.scene.add(mesh);
    this.moveCars(0);
  }

  private nextNode(at: number, cameFrom: number): number {
    const opts = this.router!.neighbours(at).filter((e) => e.cost < e.len * 2);
    const ahead = opts.filter((e) => e.to !== cameFrom);
    const pick = ahead.length ? ahead : opts.length ? opts : this.router!.neighbours(at);
    return pick.length ? pick[Math.floor(Math.random() * pick.length)].to : at;
  }

  private moveCars(dt: number) {
    const cars = this.cars;
    const router = this.router;
    if (!cars || !router) return;
    const m = new THREE.Matrix4();
    for (let i = 0; i < cars.t.length; i++) {
      let a = router.node(cars.from[i]);
      let b = router.node(cars.to[i]);
      let len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      cars.t[i] += (cars.speed[i] * dt) / len;
      if (cars.t[i] >= 1) {
        const n = this.nextNode(cars.to[i], cars.from[i]);
        cars.from[i] = cars.to[i];
        cars.to[i] = n;
        cars.t[i] = 0;
        a = router.node(cars.from[i]);
        b = router.node(cars.to[i]);
        len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      }
      const ux = (b.x - a.x) / len;
      const uy = (b.y - a.y) / len;
      const k = cars.t[i] * len;
      const side = 1.9 + (i % 3) * 0.7;
      m.makeRotationY(Math.atan2(uy, ux)).setPosition((a.x + ux * k + uy * side) * U, 0.07, -(a.y + uy * k - ux * side) * U);
      cars.mesh.setMatrixAt(i, m);
    }
    cars.mesh.instanceMatrix.needsUpdate = true;
  }

  // -------------------------------------------------------------- route & pins

  setPins(pins: CityPin[]) {
    this.pins.forEach((p) => p.el.remove());
    this.pins = pins.map((p) => {
      const l = toLocal(p.lat, p.lng);
      const el = document.createElement("div");
      el.className = `city-pin city-pin-${p.tone ?? "kitchen"}`;
      if (p.photo) {
        const img = document.createElement("img");
        img.src = p.photo;
        img.alt = "";
        img.width = 44;
        img.height = 44;
        el.appendChild(img);
      }
      const span = document.createElement("span");
      span.textContent = p.label;
      el.appendChild(span);
      this.overlay.appendChild(el);
      return { el, at: v3(l.x, 40, l.y), tone: p.tone };
    });
    this.invalidate();
  }

  setRoute(from: [number, number], to: [number, number], temps: (t: number) => number): CityRoute | null {
    if (!this.router) return null;
    const route = this.router.route(from, to);
    this.route = route;
    this.wholeRoute = null;
    // Doors open onto the street, so the pins stand where the ride begins and ends.
    for (const pin of this.pins) {
      const stop = pin.tone === "door" ? route.points[route.points.length - 1] : route.points[0];
      pin.at.copy(v3(stop.x, 40, stop.y));
    }
    disposeTree(this.routeGroup);
    this.routeGroup.clear();
    const n = Math.max(24, Math.min(900, Math.round(route.lengthM / 4)));
    const pos: number[] = [];
    const col: number[] = [];
    const uv: number[] = [];
    const side: number[] = [];
    const idx: number[] = [];
    const smooth: THREE.Vector3[] = [];
    for (let i = 0; i <= n; i++) {
      const p = sampleRoute(route, i / n);
      smooth.push(v3(p.x, 1.1, p.y));
    }
    for (let k = 0; k < 2; k++) for (let i = 1; i < n; i++) smooth[i].lerpVectors(smooth[i - 1], smooth[i + 1], 0.5);
    const dir = new THREE.Vector3();
    for (let i = 0; i <= n; i++) {
      dir.subVectors(smooth[Math.min(n, i + 1)], smooth[Math.max(0, i - 1)]).normalize();
      const p = smooth[i];
      pos.push(p.x, p.y, p.z, p.x, p.y, p.z);
      side.push(-dir.z, 0, dir.x, dir.z, 0, -dir.x);
      const rgb = thermalRgb(temps(i / n)).map((v) => Math.pow(v / 255, 2.2));
      col.push(...rgb, ...rgb);
      uv.push(-1, i / n, 1, i / n);
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("aSide", new THREE.Float32BufferAttribute(side, 3));
    g.setIndex(idx);
    const make = (ghost: boolean) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: !ghost,
        side: THREE.DoubleSide,
        vertexColors: true,
        uniforms: { uClock: this.shared.uClock, uAt: { value: 0 }, uGhost: { value: ghost ? 1 : 0 }, uLen: { value: route.lengthM } },
        vertexShader: `attribute vec3 aSide; varying vec2 vU; varying vec3 vC; void main(){ vU=uv; vC=color; float d=distance(position,cameraPosition); vec3 p=position+aSide*clamp(d*.0042,.05,1.4); gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
        fragmentShader: `varying vec2 vU; varying vec3 vC; uniform float uClock,uAt,uGhost,uLen; void main(){ float e=1.-smoothstep(.55,1.,abs(vU.x)); float done=1.-smoothstep(uAt-.001,uAt+.001,vU.y); float flow=smoothstep(.55,1.,fract(vU.y*uLen/46.-uClock*.55)); float b=mix(.45+.55*flow,1.05,done); float a=e*mix(.92,.42,uGhost)*mix(.55,1.,done); gl_FragColor=vec4(vC*b,a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`,
      });
    const solid = make(false);
    const ghost = make(true);
    ghost.uniforms.uAt = solid.uniforms.uAt;
    this.routeMat = solid;
    const a = new THREE.Mesh(g, solid);
    const b = new THREE.Mesh(g, ghost);
    a.renderOrder = 6;
    b.renderOrder = 5;
    this.routeGroup.add(b, a);

    if (!this.beacon.children.length) this.buildCourier();
    this.placeBeacon(this.progress);
    this.invalidate();
    return route;
  }

  /** A delivery rider on an e-bike with the insulated box, drawn 1.7x life size to stay readable. */
  private buildCourier() {
    const std = (color: number, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = true;
      this.beacon.add(mesh);
    };
    const rubber = std(0x15171a, 0.9);
    const frame = std(0x23282c, 0.35, 0.7);
    const jacket = std(0xdfe4e6, 0.75);
    const trouser = std(0x20262b, 0.9);
    const box = std(0xf4f6f6, 0.45);
    const skin = std(0x9a6a4c, 0.7);
    const wheel = new THREE.TorusGeometry(0.034, 0.0055, 10, 28);
    const spokes = new THREE.CylinderGeometry(0.03, 0.03, 0.002, 20);
    for (const x of [-0.055, 0.055]) {
      add(wheel, rubber, x, 0.036, 0);
      add(spokes, std(0x5d666b, 0.4, 0.6), x, 0.036, 0, Math.PI / 2);
    }
    const tube = (x0: number, y0: number, x1: number, y1: number, r: number, m: THREE.Material, z = 0) =>
      add(new THREE.CapsuleGeometry(r, Math.hypot(x1 - x0, y1 - y0), 4, 10), m, (x0 + x1) / 2, (y0 + y1) / 2, z, 0, 0, Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2);
    tube(-0.055, 0.036, -0.02, 0.085, 0.0035, frame);
    tube(-0.02, 0.085, 0.036, 0.092, 0.005, frame);
    tube(0.036, 0.1, 0.055, 0.036, 0.0035, frame);
    tube(-0.005, 0.04, 0.036, 0.085, 0.006, frame);
    add(new THREE.BoxGeometry(0.006, 0.006, 0.06), frame, 0.034, 0.112, 0);
    for (const z of [-0.012, 0.012]) {
      tube(-0.022, 0.1, 0.012, 0.082, 0.0095, trouser, z);
      tube(0.012, 0.082, 0.002, 0.042, 0.0075, trouser, z);
      tube(0.002, 0.148, 0.032, 0.116, 0.0065, jacket, z * 1.9);
    }
    tube(-0.022, 0.104, -0.002, 0.152, 0.02, jacket);
    add(new THREE.SphereGeometry(0.0135, 18, 14), skin, 0.009, 0.182, 0);
    add(new THREE.SphereGeometry(0.0165, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), std(0x1c2226, 0.3), 0.008, 0.185, 0);
    add(new THREE.BoxGeometry(0.062, 0.07, 0.066), box, -0.054, 0.142, 0);
    add(new THREE.BoxGeometry(0.0635, 0.005, 0.0675), std(0x12181b), -0.054, 0.166, 0);
    const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.6, 3.8) });
    add(new THREE.SphereGeometry(0.0055, 10, 8), lamp, 0.052, 0.1, 0);
    add(new THREE.BoxGeometry(0.004, 0.008, 0.02), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.3, 0.15) }), -0.088, 0.115, 0);
    const beam = new THREE.SpotLight(0xfff0d2, 9, 9, 0.5, 0.7, 1.6);
    beam.position.set(0.05, 0.1, 0);
    beam.target.position.set(3, -0.4, 0);
    this.beacon.add(beam, beam.target);
    this.beacon.scale.setScalar(1.7);
  }

  private placeBeacon(t: number) {
    if (!this.route) return;
    const p = sampleRoute(this.route, t);
    this.beacon.position.copy(v3(p.x, 0.65, p.y));
    // Facing from just behind to just ahead rounds the corners, and is right however the rider got here.
    const near = 6 / this.route.lengthM;
    const from = sampleRoute(this.route, Math.max(0, t - near));
    const to = sampleRoute(this.route, Math.min(1, t + near));
    this.beacon.rotation.y = Math.atan2(to.y - from.y, to.x - from.x);
    if (this.routeMat) this.routeMat.uniforms.uAt.value = t;
  }

  /** Text shown beside the courier, e.g. a temperature. */
  setCourierLabel(text: string, color: string) {
    if (this.courierEl.textContent !== text) this.courierEl.textContent = text;
    this.courierEl.style.setProperty("--chip", color);
  }

  setProgress(t: number) {
    this.progress = Math.min(1, Math.max(0, t));
    if (this.opts.still) {
      this.shown = this.progress;
      this.placeBeacon(this.shown);
    }
    this.invalidate();
  }

  setJourney(t: number) {
    this.mode = "journey";
    this.journey = Math.min(1, Math.max(0, t));
    if (this.opts.still) this.journeyShown = this.journey;
    this.invalidate();
  }

  setCamera(mode: CityCamera, onOrbit?: () => void) {
    if (onOrbit) this.onOrbit = onOrbit;
    this.mode = mode;
    if (mode === "journey") this.controls.enabled = false;
    if (this.opts.still) this.snapCamera = true;
    this.invalidate();
  }

  zoom(factor: number) {
    const off = this.camera.position.clone().sub(this.controls.target);
    off.setLength(THREE.MathUtils.clamp(off.length() * factor, this.controls.minDistance, this.controls.maxDistance));
    this.mode = "orbit";
    this.camera.position.copy(this.controls.target).add(off);
    this.invalidate();
  }

  orbit(dTheta: number, dPhi: number) {
    const s = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    s.theta += dTheta;
    s.phi = THREE.MathUtils.clamp(s.phi + dPhi, 0.15, Math.PI * 0.485);
    this.mode = "orbit";
    this.onOrbit?.();
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3().setFromSpherical(s));
    this.invalidate();
  }

  // --------------------------------------------------------------- environment

  setEnvironment(date: Date, weather: CityWeather) {
    const { altitude, azimuth } = sunPosition(date);
    const dir = new THREE.Vector3(Math.sin(azimuth) * Math.cos(altitude), Math.sin(altitude), -Math.cos(azimuth) * Math.cos(altitude));
    const cloud = weather.cloudPct / 100;
    const day = THREE.MathUtils.smoothstep(dir.y, -0.06, 0.2);
    const dusk = Math.exp(-(((dir.y + 0.01) / 0.13) ** 2));
    this.shared.uSun.value.copy(dir);
    this.shared.uCloud.value = cloud;
    this.shared.uNight.value = 1 - THREE.MathUtils.smoothstep(dir.y, -0.06, 0.12);
    this.shared.uWet.value = weather.rainMm > 0 ? 1 : 0;
    this.shared.uSnow.value = weather.snowCm > 0 ? 1 : 0;

    const moon = new THREE.Vector3(-0.45, 0.72, 0.35).normalize();
    const lightDir = dir.y > 0.02 ? dir : moon;
    this.sun.userData.dir = lightDir.clone();
    this.sun.color.set(dir.y > 0.02 ? new THREE.Color(1, 0.55, 0.28).lerp(new THREE.Color(1, 0.96, 0.9), THREE.MathUtils.smoothstep(dir.y, 0.02, 0.42)) : 0x8fa9d8);
    this.sun.intensity = dir.y > 0.02 ? (1.6 + 3.4 * day) * (1 - cloud * 0.72) : 0.42;
    this.hemi.intensity = 0.14 + day * 0.75 + dusk * 0.12;
    const fog = new THREE.Color(0.030, 0.038, 0.062).lerp(new THREE.Color(0.55, 0.66, 0.78), day).lerp(new THREE.Color(0.55, 0.30, 0.22), dusk * 0.55);
    (this.scene.fog as THREE.FogExp2).color.copy(fog);
    (this.scene.fog as THREE.FogExp2).density = 0.00075 + cloud * 0.0007 + (weather.rainMm > 0 ? 0.0022 : 0) + (weather.snowCm > 0 ? 0.003 : 0);
    this.renderer.toneMappingExposure = 1.02 + (1 - day) * 0.42;
    if (this.bloom) {
      this.bloom.strength = 0.1 + this.shared.uNight.value * 0.24;
      this.bloom.threshold = 0.95;
    }

    const envScene = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), this.skyMat.clone());
    (dome.material as THREE.ShaderMaterial).uniforms = this.skyMat.uniforms;
    (dome.material as THREE.ShaderMaterial).toneMapped = false;
    envScene.add(dome);
    const rt = this.pmrem.fromScene(envScene, 0.02);
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.95 + (1 - day) * 0.35;
    this.envTarget?.dispose();
    this.envTarget = rt;
    disposeTree(envScene);

    this.setPrecipitation(weather);
    this.updateShadow(true);
    this.invalidate();
  }

  private setPrecipitation(w: CityWeather) {
    if (this.rain) {
      disposeTree(this.rain);
      this.scene.remove(this.rain);
      this.rain = null;
    }
    const snow = w.snowCm > 0;
    if ((!snow && w.rainMm <= 0) || this.opts.still) return;
    const n = this.opts.tier === "low" ? 1800 : 9000;
    const seeds = new Float32Array(n * (snow ? 1 : 2) * 4);
    for (let i = 0; i < n; i++) {
      const s = [Math.random(), Math.random(), Math.random()];
      if (snow) seeds.set([...s, 0], i * 4);
      else {
        seeds.set([...s, 0], i * 8);
        seeds.set([...s, 1], i * 8 + 4);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array((seeds.length / 4) * 3), 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uClock: this.shared.uClock, uSnow: { value: snow ? 1 : 0 }, uPx: { value: this.renderer.getPixelRatio() } },
      vertexShader: `attribute vec4 aSeed; uniform float uClock,uSnow,uPx; varying float vA; void main(){ float box=60.; float sp=mix(34.,3.2,uSnow); vec3 p=aSeed.xyz*box; p.y-=uClock*sp*(.7+.6*aSeed.x); p.x+=mix(uClock*3.,sin(uClock*.8+aSeed.y*30.)*1.4+uClock*1.1,uSnow); p=mod(p-cameraPosition,box)-box*.5; vec3 w=cameraPosition+p; w.y+=aSeed.w*(1.-uSnow)*1.1; vec4 mv=viewMatrix*vec4(w,1.); vA=smoothstep(30.,8.,-mv.z)*smoothstep(.6,3.,-mv.z); gl_Position=projectionMatrix*mv; gl_PointSize=uPx*mix(1.,30./max(1.,-mv.z),uSnow); }`,
      fragmentShader: `varying float vA; uniform float uSnow; void main(){ float a=vA*mix(.22,.8,uSnow); if(uSnow>.5){ a*=smoothstep(.5,.15,length(gl_PointCoord-.5)); } gl_FragColor=vec4(vec3(.80,.86,.95),a); }`,
    });
    this.rain = snow ? new THREE.Points(g, mat) : new THREE.LineSegments(g, mat);
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);
  }

  private shadowAt = new THREE.Vector3(1e9, 0, 0);
  private shadowSpan = 0;

  private updateShadow(force = false) {
    if (!this.sun.castShadow) {
      const d = (this.sun.userData.dir as THREE.Vector3 | undefined) ?? new THREE.Vector3(0.4, 0.8, 0.4);
      this.sun.position.copy(d).multiplyScalar(200);
      return;
    }
    const dist = this.camera.position.distanceTo(this.camLook);
    const span = THREE.MathUtils.clamp(dist * 1.15, 26, 190);
    const moved = this.shadowAt.distanceTo(this.camLook);
    if (!force && moved < this.shadowSpan * 0.3 && Math.abs(span - this.shadowSpan) < this.shadowSpan * 0.35) return;
    this.shadowAt.copy(this.camLook);
    this.shadowSpan = span;
    const d = (this.sun.userData.dir as THREE.Vector3 | undefined) ?? new THREE.Vector3(0.4, 0.8, 0.4);
    this.sun.target.position.copy(this.camLook).setY(0);
    this.sun.position.copy(this.sun.target.position).addScaledVector(d, 260);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -span;
    c.right = c.top = span;
    c.near = 20;
    c.far = 560;
    c.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
  }

  // -------------------------------------------------------------------- frames

  /** Backs away until the kitchen, the door and the streets between them clear everything laid over the map. */
  private frameRoute(r: CityRoute): { pos: THREE.Vector3; look: THREE.Vector3 } {
    const points = [0, 0.25, 0.5, 0.75, 1].map((t) => sampleRoute(r, t));
    const [a, b] = [points[0], points[4]];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    // The route runs across a wide screen, and up a tall one.
    const tall = this.camera.aspect < 0.9;
    const yaw = tall ? Math.atan2(b.y - a.y, b.x - a.x) + 0.3 : -1.15;
    const clear = tall ? { side: 0.6, top: 0.12, bottom: -0.55 } : { side: 0.8, top: 0.45, bottom: -0.65 };
    const eye = this.camera.clone();
    for (let d = 500; ; d *= 1.04) {
      // Looking a little past the middle lowers the route on the screen, out from under the temperature.
      for (let past = 0; past <= 0.6; past += 0.05) {
        const pos = v3(mid.x + Math.cos(yaw) * d, d * (tall ? 0.42 : 0.5), mid.y + Math.sin(yaw) * d);
        const look = v3(mid.x - Math.cos(yaw) * d * past, 0, mid.y - Math.sin(yaw) * d * past);
        eye.position.copy(pos);
        eye.lookAt(look);
        eye.updateMatrixWorld();
        const fits = points.every((p) => {
          const s = v3(p.x, 0, p.y).project(eye);
          return Math.abs(s.x) < clear.side && s.y < clear.top && s.y > clear.bottom;
        });
        if (fits || d > 8000) return { pos, look };
      }
    }
  }

  private desiredCamera(): { pos: THREE.Vector3; look: THREE.Vector3 } | null {
    const r = this.route;
    if (!r) return null;
    const mid = sampleRoute(r, 0.5);
    const a = r.points[0];
    const b = r.points[r.points.length - 1];
    const span = Math.max(500, Math.hypot(a.x - b.x, a.y - b.y));
    const wide = (yaw: number, k = 1) => ({
      pos: v3(mid.x + Math.cos(yaw) * span * 1.02 * k, span * 0.5 * k, mid.y + Math.sin(yaw) * span * 1.02 * k),
      look: v3(mid.x - Math.cos(yaw) * span * 0.12, 0, mid.y - Math.sin(yaw) * span * 0.12),
    });
    const chase = (t: number, back: number, up: number, ahead: number) => {
      // The camera travels the same street a little behind the rider, so it never cuts through a building.
      const avg = (d: number) => {
        let x = 0;
        let y = 0;
        for (let i = -2; i <= 2; i++) {
          const metres = t * r.lengthM + d + i * 9;
          const s = sampleRoute(r, metres / r.lengthM);
          const before = Math.min(0, metres); // the street carries on behind the kitchen
          x += (s.x + Math.cos(s.heading) * before) / 5;
          y += (s.y + Math.sin(s.heading) * before) / 5;
        }
        return { x, y };
      };
      const p = avg(-back);
      const q = avg(ahead);
      return { pos: v3(p.x, up, p.y), look: v3(q.x, 5, q.y) };
    };
    const whole = () => (this.wholeRoute ??= this.frameRoute(r));
    if (this.mode === "overview") return whole();
    if (this.mode === "follow") return chase(this.shown, 46, 21, 26);
    // From down the street, where nothing stands in the way.
    const door = () => {
      const { heading } = sampleRoute(r, 1 - 12 / r.lengthM);
      const [x, y] = [Math.cos(heading), Math.sin(heading)];
      return { pos: v3(b.x - x * 105, 46, b.y - y * 105), look: v3(b.x + x * 12, 8, b.y + y * 12) };
    };
    if (this.mode === "door") return door();
    if (this.mode === "journey") {
      const t = this.journeyShown;
      const mixCam = (p: ReturnType<typeof wide>, q: ReturnType<typeof wide>, k: number) => {
        const e = k * k * (3 - 2 * k);
        return { pos: p.pos.clone().lerp(q.pos, e), look: p.look.clone().lerp(q.look, e) };
      };
      const ride = (x: number) => chase(THREE.MathUtils.clamp((x - 0.3) / 0.52, 0, 1), 46, 21, 26);
      const opening = this.camera.aspect < 0.9 ? whole() : wide(-1.0 - t * 1.2, 1.25);
      const above = chase(0, 190, 150, 30); // over the kitchen's own street, so the way down is clear
      if (t < 0.16) return mixCam(opening, above, t / 0.16);
      if (t < 0.32) return mixCam(above, ride(0.32), (t - 0.16) / 0.16);
      if (t < 0.84) return ride(t);
      return mixCam(ride(0.84), door(), (t - 0.84) / 0.16);
    }
    return null;
  }

  private step(dt: number) {
    this.shared.uClock.value += dt;
    const k = this.opts.still ? 1 : 1 - Math.exp(-dt * 5);
    if (this.mode === "journey" && Math.abs(this.journey - this.journeyShown) > 0.2) {
      // The visitor jumped, or arrived halfway down the page: cut there, since flying would go through buildings.
      this.journeyShown = this.journey;
      this.shown = rideFraction(this.journey);
      this.placeBeacon(this.shown);
      this.snapCamera = true;
    }
    this.journeyShown += (this.journey - this.journeyShown) * k;
    const goal = this.mode === "journey" ? rideFraction(this.journeyShown) : this.progress;
    const before = this.shown;
    this.shown += (goal - this.shown) * k;
    if (Math.abs(this.shown - before) > 1e-6 || dt === 0) this.placeBeacon(this.shown);
    this.opts.onFrameProgress?.({ t: this.shown });
    this.moveCars(dt);

    const want = this.desiredCamera();
    if (want) {
      if (this.snapCamera || this.opts.still) {
        this.camPos.copy(want.pos);
        this.camLook.copy(want.look);
        this.snapCamera = false;
      } else {
        const c = 1 - Math.exp(-dt * (this.mode === "journey" ? 4 : 2.4));
        this.camPos.copy(this.camera.position).lerp(want.pos, c);
        this.camLook.copy(this.controls.target).lerp(want.look, c);
      }
      this.camera.position.copy(this.camPos);
      this.controls.target.copy(this.camLook);
      this.camera.lookAt(this.camLook);
    } else {
      this.controls.enabled = true;
      this.controls.update();
      this.camLook.copy(this.controls.target);
    }
    this.updateShadow();
  }

  private project = new THREE.Vector3();

  private placeLabel(el: HTMLElement, at: THREE.Vector3) {
    const p = this.project.copy(at).project(this.camera);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const on = p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05;
    el.style.opacity = on ? "1" : "0";
    if (on) el.style.transform = `translate3d(${(((p.x + 1) / 2) * w).toFixed(1)}px, ${(((1 - p.y) / 2) * h).toFixed(1)}px, 0)`;
  }

  private render() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    // Above the rooftops from afar, at the entrance once the camera is in the street.
    const atDoor = this.mode === "door" || (this.mode === "journey" && this.journeyShown > 0.9);
    this.pins.forEach((p) => {
      p.at.y = (atDoor && p.tone === "door" ? 7 : 40) * U;
      this.placeLabel(p.el, p.at);
    });
    if (this.route) this.placeLabel(this.courierEl, this.project.copy(this.beacon.position).add(new THREE.Vector3(0, 0.5, 0)).clone());
    else this.courierEl.style.opacity = "0";
  }

  /** Draw one frame now if the loop is idle (reduced motion, or paused offscreen). */
  invalidate() {
    if (this.running || this.disposed || !this.ready || !this.opts.still) return;
    this.step(0);
    this.render();
  }

  resize() {
    const w = Math.max(2, this.container.clientWidth);
    const h = Math.max(2, this.container.clientHeight);
    this.renderer.setPixelRatio(this.governor.scale);
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(this.governor.scale);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.wholeRoute = null;
    this.invalidate();
  }

  run() {
    if (this.running || this.disposed || this.opts.still) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      const dt = now - this.last;
      this.last = now;
      this.governor.sample(dt);
      this.step(Math.min(0.05, dt / 1000));
      this.render();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose() {
    this.disposed = true;
    this.stop();
    this.worker?.terminate();
    this.controls.dispose();
    disposeTree(this.scene);
    this.composer?.passes.forEach((p) => p.dispose?.());
    this.composer?.dispose();
    this.envTarget?.dispose();
    this.pmrem.dispose();
    this.renderer.domElement.removeEventListener("webglcontextlost", this.handleLost);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.overlay.remove();
  }
}
