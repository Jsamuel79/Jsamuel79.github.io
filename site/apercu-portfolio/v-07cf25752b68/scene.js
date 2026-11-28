// Une seule scène, un seul canvas fixe : la caméra voyage d'un objet à l'autre au défilement.
// Terre (textures du site actuel), orbites visibles, astéroïdes qui s'écartent du pointeur,
// Tux sur sa banquise, la Lune et l'atterrisseur qui s'y pose, puis une caméra de profondeur,
// un vieux terminal et une baie de serveurs : un objet par compétence.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { reduce, params, light, simplify, GLSL_NOISE } from "./common.js";
import { createGovernor } from "./quality.js";
import { createTux } from "./tux.js";
import { createLander } from "./lander.js";
import { createOak } from "./oak.js";
import { createTerminal } from "./terminal.js";
import { createRack } from "./rack.js";
import { createDiag } from "./diag.js";

const canvas = document.getElementById("scene");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: params.has("capture") });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = !light; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.debug.checkShaderErrors = params.has("perf"); // la vérification bloque le fil principal à chaque nouveau programme
// Téléphone : moins de pixels dès le départ, et encore un cran de moins si les images traînent.
const governor = light ? createGovernor(Math.min(devicePixelRatio, 1.25), { levels: [1.25, 1, 0.85, 0.7] }) : null;
const diag = params.has("diag") ? createDiag(renderer) : null;
const loading = window.__load || { done() {} }; // barre de chargement (script dans la page)

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 1500);
const SUN = new THREE.Vector3(-1, 0.25, 0.35).normalize();
const sunU = { value: SUN };
const HUE = { lava: 0xff5a3c, sun: 0xffc928, mint: 0x3ddc97, cobalt: 0x5b74ff };

// ---------- Lumières ----------
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.22;
const sunLight = new THREE.DirectionalLight(0xfff2e2, 3.1);
sunLight.shadow.mapSize.setScalar(light ? 1024 : 2048); sunLight.shadow.bias = -0.0004; sunLight.shadow.normalBias = 0.01;
scene.add(sunLight, sunLight.target);
const fill = new THREE.DirectionalLight(0x7fa6d6, 0.55); fill.position.set(1, -0.3, -0.6); scene.add(fill); // reflet bleuté de la Terre
scene.add(new THREE.HemisphereLight(0x1c2c40, 0x05070a, 0.35));

// ---------- Fond : nébuleuse sombre calculée une fois dans un cube ----------
{
  const skyScene = new THREE.Scene();
  skyScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { sun: sunU },
    vertexShader: `varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform vec3 sun; varying vec3 vDir; ${GLSL_NOISE}
      void main(){
        vec3 d=normalize(vDir);
        vec3 gN=normalize(vec3(0.3,1.0,-0.45));
        float band=exp(-pow(dot(d,gN)/0.26,2.));
        float f1=fbm(d*2.1+3.1), f2=fbm(d*4.3+vec3(f1*1.7)), lane=smoothstep(0.5,0.78,fbm(d*7.+11.));
        vec3 col=vec3(0.005,0.010,0.017);
        col+=vec3(0.018,0.07,0.085)*smoothstep(0.38,0.85,f1)*(0.55+band);          // nuée sarcelle
        col+=vec3(0.09,0.038,0.022)*smoothstep(0.48,0.9,f2)*(0.3+band*1.3);        // poussière rouille
        col+=vec3(0.045,0.055,0.07)*band*(0.45+f2)*(1.-lane*0.85);                  // voie lactée et ses bandes sombres
        float s=max(dot(d,sun),0.);
        col+=vec3(1.,.72,.45)*(pow(s,10.)*0.10+pow(s,90.)*0.35);                    // lumière du Soleil
        gl_FragColor=vec4(col,1.);
      }`,
  })));
  const rt = new THREE.WebGLCubeRenderTarget(light ? 256 : 1024, { type: THREE.HalfFloatType });
  new THREE.CubeCamera(0.1, 100, rt).update(renderer, skyScene);
  scene.background = rt.texture;
}

// ---------- Étoiles : trois couches à des distances réelles, donc une vraie parallaxe ----------
const starMat = new THREE.ShaderMaterial({
  uniforms: { time: { value: 0 }, pr: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute float size; attribute float phase; attribute vec3 color; uniform float time, pr; varying vec3 vC; varying float vA;
    void main(){ vC=color; vA=0.75+0.25*sin(time*(0.8+phase*2.)+phase*40.); vec4 mv=modelViewMatrix*vec4(position,1.);
      gl_PointSize=size*pr*(0.85+0.15*vA); gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `varying vec3 vC; varying float vA; void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d); a*=a; gl_FragColor=vec4(vC*a*vA,1.); }`,
});
function starLayer(n, r0, r1, s0, s1, seed, dim = 1) {
  let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pos = new Float32Array(n * 3), size = new Float32Array(n), phase = new Float32Array(n), col = new Float32Array(n * 3);
  const tint = [[1, .86, .72], [1, .97, .92], [.8, .88, 1], [.72, .82, 1]];
  for (let i = 0; i < n; i++) {
    const u = r() * 2 - 1, a = r() * Math.PI * 2, rad = r0 + (r1 - r0) * r(), q = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * q * rad, u * rad, Math.sin(a) * q * rad], i * 3);
    const b = Math.pow(r(), 3); size[i] = s0 + (s1 - s0) * b; phase[i] = r();
    const t = tint[(r() * 4) | 0], k = (0.35 + 0.65 * b) * dim; col.set([t[0] * k, t[1] * k, t[2] * k], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("size", new THREE.BufferAttribute(size, 1));
  g.setAttribute("phase", new THREE.BufferAttribute(phase, 1)); g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const p = new THREE.Points(g, starMat); p.frustumCulled = false; scene.add(p); return p;
}
starLayer(light ? 1300 : 2600, 400, 700, 1.2, 3.4, 11);
starLayer(light ? 350 : 700, 40, 110, 1.4, 3.6, 23);
if (!light) starLayer(260, 9, 26, 1.0, 2.2, 37, 0.45); // poussière proche : bouge le plus au passage de la caméra

// ---------- Terre ----------
const tl = new THREE.TextureLoader();
const assets = []; // textures et roche : le préchauffage du téléphone les attend
const tex = (f, srgb = true) => { let ok; assets.push(new Promise((r) => (ok = r))); const done = () => { loading.done(f); ok(); }; const t = tl.load("./v-07cf25752b68/assets/textures/" + f, done, undefined, done); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const sys = new THREE.Group(); scene.add(sys); // tout ce qui tourne quand on fait glisser la planète
const earthU = { dayMap: { value: tex("earth-day.webp") }, nightMap: { value: tex("earth-night.webp") }, cloudMap: { value: tex("earth-clouds.webp", false) }, sun: sunU, cloudShift: { value: 0 }, hover: { value: 0 } };
const earth = new THREE.Mesh(new THREE.SphereGeometry(1, light ? 72 : 128, light ? 54 : 96), new THREE.ShaderMaterial({
  uniforms: earthU,
  vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vP;
    void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform sampler2D dayMap, nightMap, cloudMap; uniform vec3 sun; uniform float cloudShift, hover;
    varying vec2 vUv; varying vec3 vN; varying vec3 vP;
    void main(){
      vec3 n=normalize(vN); vec3 v=normalize(cameraPosition-vP);
      float mu=dot(n,sun); float day=smoothstep(-0.06,0.22,mu);
      vec3 albedo=texture2D(dayMap,vUv).rgb; vec3 lights=texture2D(nightMap,vUv).rgb;
      float cloud=texture2D(cloudMap,vUv+vec2(cloudShift,0.)).r;
      float ocean=smoothstep(0.02,0.10,albedo.b-albedo.r)*(1.-smoothstep(0.35,0.55,dot(albedo,vec3(.33))));
      vec3 h=normalize(sun+v); float spec=pow(max(dot(n,h),0.),90.)*ocean*(1.-cloud)*1.6;
      vec3 lit=albedo*max(mu,0.)*1.25+vec3(1.,.93,.82)*spec*max(mu,0.);
      lit=mix(lit, vec3(max(mu,0.)*1.1), cloud*0.85);
      vec3 col=lit+lights*vec3(1.,.78,.5)*1.7*(1.-day)*(1.-cloud*0.7);
      float fr=pow(1.-max(dot(n,v),0.),3.);
      vec3 sky=mix(vec3(.85,.55,.35), vec3(.30,.55,1.), smoothstep(0.,0.3,mu));
      col+=sky*fr*(0.7+hover*0.6)*smoothstep(-0.02,0.3,mu);
      gl_FragColor=vec4(col,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}));
earth.rotation.y = 3.4;
const earthTilt = new THREE.Group(); earthTilt.rotation.z = THREE.MathUtils.degToRad(23.4); earthTilt.add(earth); sys.add(earthTilt);
const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.04, light ? 64 : 96, light ? 40 : 64), new THREE.ShaderMaterial({
  uniforms: { sun: sunU, hover: earthU.hover }, transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec3 vN; varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform vec3 sun; uniform float hover; varying vec3 vN; varying vec3 vP;
    void main(){ vec3 v=normalize(cameraPosition-vP); float rim=1.-abs(dot(normalize(vN),v));
      float a=pow(smoothstep(0.5,1.0,rim),2.)*(1.-smoothstep(0.93,1.0,rim));
      float lit=smoothstep(-0.3,0.45,dot(normalize(vN),sun));
      gl_FragColor=vec4(vec3(.32,.58,1.)*a*(lit*0.95+0.08)*(1.+hover*0.8),1.); }`,
}));
sys.add(atmo);
// La Réunion, comme sur le site actuel
{
  const lat = -21.1, lon = 55.5, u = (lon + 180) / 360, th = (90 - lat) / 180 * Math.PI;
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 8), new THREE.MeshBasicMaterial({ color: HUE.sun }));
  m.position.set(-Math.cos(u * Math.PI * 2) * Math.sin(th), Math.cos(th), Math.sin(u * Math.PI * 2) * Math.sin(th)).multiplyScalar(1.004);
  earth.add(m);
}

// ---------- Orbites visibles ----------
function ring(radius, ecc, incl, color, opacity, parent = sys, yaw = 0) {
  const pts = new THREE.EllipseCurve(0, 0, radius, radius * (1 - ecc)).getPoints(240).map((p) => new THREE.Vector3(p.x, 0, p.y));
  const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  const g = new THREE.Group(); g.rotation.set(incl, yaw, 0); g.add(line); parent.add(g); return { g, line };
}
// les six projets du site actuel, chacun sur son orbite (données de src/data/projects.ts, rayons divisés par 2)
const PROJECTS = [
  ["Lunar Lander", "lava", 1.75, 0.16, 0.22, 0, 0.2, 0.12], ["Persona", "sun", 2.1, 0.125, -0.34, 2.1, 0.17, 0.2],
  ["Interstonar", "cobalt", 2.45, 0.1, 0.46, 4.0, 0.24, 0.08], ["Werewolf Narrator", "mint", 1.95, 0.185, -0.15, 1.1, 0.13, 0.16],
  ["QR Visualizer", "mint", 2.28, 0.145, 0.32, 3.2, 0.15, 0.1], ["This portfolio", "cobalt", 2.65, 0.085, -0.5, 5.3, 0.19, 0.22],
].map(([name, hue, radius, speed, incl, phase, size, ecc]) => ({ name, hue, radius, speed, incl, phase, size: size * 0.42, ecc, ...ring(radius, ecc, incl, HUE[hue], 0.22) }));
const relayRing = ring(1.38, 0.02, -0.62, 0xd7e3ef, 0.16);
const MOON_R = 0.56, MOON_ORBIT = 7.6, MOON_INCL = 0.09;
ring(MOON_ORBIT, 0, MOON_INCL, 0xc9d3dc, 0.12, scene);

// ---------- Roches : modèle scanné (Poly Haven, CC0), teinté ----------
const rocks = { proto: null, belt: null, data: [] };
const mobile = () => innerWidth <= 760;
let rockDone; assets.push(new Promise((r) => (rockDone = r)));
new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load("./v-07cf25752b68/assets/models/rock.glb", (gltf) => {
  let mesh = null; gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  const geo = mesh.geometry.clone(); geo.computeBoundingSphere(); const bs = geo.boundingSphere;
  geo.translate(-bs.center.x, -bs.center.y, -bs.center.z); geo.scale(1 / bs.radius, 1 / bs.radius, 1 / bs.radius);
  rocks.proto = { geo, mat: mesh.material };
  const small = light ? simplify(geo, 0.14) : geo;
  for (const p of PROJECTS) {
    const mat = mesh.material.clone(); mat.color = new THREE.Color(HUE[p.hue]).lerp(new THREE.Color(0xffffff), 0.25); mat.emissive = new THREE.Color(HUE[p.hue]); mat.emissiveIntensity = 0.12;
    p.body = new THREE.Mesh(light ? small : geo, mat); p.body.scale.setScalar(p.size); p.g.add(p.body);
  }
  // ceinture : la plupart grises, une partie aux couleurs du site
  const N = mobile() ? 36 : 140; const bm = mesh.material.clone(); bm.envMapIntensity = 0.3;
  // roches de quelques pixels : allégées sur téléphone ; sphère englobante pour ne rien dessiner quand la ceinture est hors champ
  rocks.belt = new THREE.InstancedMesh(light ? simplify(geo, 0.36) : geo, bm, N); rocks.belt.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5.5);
  let s = 2026; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const palette = [HUE.lava, HUE.sun, HUE.mint, HUE.cobalt, 0xa4a9bd, 0xa4a9bd, 0xa4a9bd, 0xa4a9bd];
  for (let i = 0; i < N; i++) {
    rocks.data.push({ radius: 2.95 + r() * 0.9, angle: r() * Math.PI * 2, height: (r() - 0.5) * 0.35, scale: 0.016 + Math.pow(r(), 2.2) * 0.05,
      axis: new THREE.Vector3(r() - .5, r() - .5, r() - .5).normalize(), spin: 0.3 + r() * 1.2, offset: new THREE.Vector3() });
    rocks.belt.setColorAt(i, new THREE.Color(palette[(r() * palette.length) | 0]).lerp(new THREE.Color(0xffffff), 0.2));
  }
  sys.add(rocks.belt);
  loading.done("rock.glb"); rockDone();
}, (e) => e.total && loading.done("rock.glb", Math.min(0.99, e.loaded / e.total)), () => { loading.done("rock.glb"); rockDone(); });

// ---------- Satellite relais ----------
const relay = new THREE.Group();
{
  const foil = new THREE.MeshStandardMaterial({ color: 0xd9a23c, metalness: 1, roughness: 0.32 });
  relay.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.07), foil));
  const panel = new THREE.MeshStandardMaterial({ color: 0x1b2c55, metalness: 0.5, roughness: 0.3 });
  for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.003, 0.05), panel); p.position.x = sx * 0.11; relay.add(p); }
  relayRing.g.add(relay);
}

// ---------- Lune : texture réelle (Solar System Scope, CC BY 4.0), relief fin calculé pour les vues rapprochées ----------
const moonMap = tex("moon-2k.webp");
const moonMat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0 });
moonMat.onBeforeCompile = (sh) => {
  sh.uniforms.moonMap = { value: moonMap };
  sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vObj; varying vec2 vMUv;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvObj = position; vMUv = uv;");
  sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
    uniform sampler2D moonMap; varying vec2 vMUv; varying vec3 vObj; ${GLSL_NOISE}
    float crat(vec3 p){ vec3 b=floor(p-0.5); float h=0.;
      for(int x=0;x<2;x++) for(int y=0;y<2;y++) for(int z=0;z<2;z++){ vec3 c=b+vec3(x,y,z); if(h1(c+5.3)>0.6) continue;
        vec3 o=c+0.25+0.5*h3(c); float r=0.2+0.26*h1(c+11.1); float d=length(p-o)/r;
        if(d<1.5) h+=(d<1.?(d*d-1.)*0.9:0.)+0.3*exp(-pow((d-1.)*4.5,2.)); }
      return h; }
    // seulement les petits cratères : les grands sont ceux de la texture
    float moonH(vec3 p){ return ${light ? "crat(p*37.)*0.035+vn(p*160.)*0.006" : "crat(p*15.)*0.06+crat(p*37.)*0.035+crat(p*92.)*0.016+crat(p*230.)*0.007+vn(p*400.)*0.003"}; }
    vec3 perturbArb(vec3 sp, vec3 sn, vec2 dh, float fd){ vec3 sx=normalize(dFdx(sp)), sy=normalize(dFdy(sp)); vec3 r1=cross(sy,sn), r2=cross(sn,sx);
      float det=dot(sx,r1)*fd; return normalize(abs(det)*sn-sign(det)*(dh.x*r1+dh.y*r2)); }`)
    .replace("vec4 diffuseColor = vec4( diffuse, opacity );", `vec3 mp=normalize(vObj); float mh=moonH(mp);
      vec3 tc=texture2D(moonMap,vMUv).rgb;
      float det=(0.86+0.28*vn(mp*120.))*${light ? "1." : "(0.9+0.2*vn(mp*700.))"}*(1.+mh*0.9);
      vec4 diffuseColor=vec4(tc*0.5*det,1.);`)
    .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal=perturbArb(-vViewPosition, normal, vec2(dFdx(mh),dFdy(mh))*0.14, faceDirection);");
};
const moon = new THREE.Mesh(new THREE.SphereGeometry(MOON_R, light ? 96 : 160, light ? 72 : 120), moonMat); moon.receiveShadow = true; scene.add(moon);
const moonState = { phase: 4.37 }; // quartier : le site d'atterrissage reçoit le Soleil de côté
// le site d'atterrissage, dans le repère de la sphère : mer de la Tranquillité (0,67° N, 23,47° E)
const SITE_OBJ = (() => { const lat = THREE.MathUtils.degToRad(0.674), lon = THREE.MathUtils.degToRad(23.473), ph = Math.PI + lon;
  return new THREE.Vector3(-Math.cos(ph) * Math.cos(lat), Math.sin(lat), Math.sin(ph) * Math.cos(lat)).normalize(); })();

// ---------- Tux et l'atterrisseur ----------
const T = new THREE.Vector3(3.4, 2.6, 3.8);
const tux = createTux(); tux.root.scale.setScalar(0.33); tux.root.position.copy(T);
tux.root.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
const tuxSpin = new THREE.Group(); tuxSpin.position.copy(T); tux.root.position.set(0, 0, 0); tuxSpin.add(tux.root); scene.add(tuxSpin);
const lander = createLander(); lander.root.scale.setScalar(0.06); scene.add(lander.root);

// ---------- Vision, C, Laravel : un objet par compétence, côté nuit de la Terre ----------
// d : direction objet -> caméra, choisie pour que la Terre reste derrière la caméra et que le Soleil éclaire de trois quarts
const OBJ = {
  oak: { O: new THREE.Vector3(4.6, 1.5, -3.5), s: 0.42, D: 1.3, Dm: 1.5, look: 0.25, lookM: 0.24, face: 0, up: 0.25 },
  term: { O: new THREE.Vector3(5.7, -0.7, 0.9), s: 0.42, D: 1.6, Dm: 1.32, look: 0.2, lookM: 0.2, face: 0, up: 0.25 },
  rack: { O: new THREE.Vector3(4.0, -2.3, 3.9), s: 0.6, D: 1.55, Dm: 1.8, look: 0.24, lookM: 0.2, face: 0, up: 0.02 },
};
for (const o of Object.values(OBJ)) {
  o.d = o.O.clone().normalize().negate().multiplyScalar(0.75).addScaledVector(SUN, 0.55).add(new THREE.Vector3(0, o.up, 0)).normalize();
  o.yaw = Math.atan2(o.d.x, o.d.z) + o.face; o.F = o.O.clone().add(new THREE.Vector3(0, 0.22, 0));
}
// Ces trois objets sont loin de la première vue : construits après elle, un par un (ou tout de suite si on y arrive).
// Sur téléphone, tout est construit et dessiné une fois avant la fin de la barre (voir prepare).
const SKILLS = [[OBJ.oak, createOak], [OBJ.term, createTerminal], [OBJ.rack, createRack]];
function build(n) {
  const [o, create] = SKILLS[n];
  if (o.m) return;
  const m = create(); m.root.scale.setScalar(o.s); m.root.position.copy(o.O); m.root.rotation.y = o.yaw; scene.add(m.root); o.m = m;
  if (n === 2) m.update(0, 0, reduce, false, renderer.getPixelRatio());
}

// ---------- Étapes du voyage (une par section) ----------
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const far = () => (innerWidth <= 760 ? 1.3 : 1); // téléphone : un peu plus de recul, le texte prend le bas de l'écran
const site = { n: V(0, 1, 0), L: V(), t1: V(), side: V() };
function landingSite() {
  const e = moon.position.clone().negate().normalize();
  const u = SUN.clone().addScaledVector(e, -SUN.dot(e)).normalize();
  const a = 0.3; site.n.copy(e).multiplyScalar(Math.sin(a)).addScaledVector(u, Math.cos(a)).normalize();
  site.L.copy(moon.position).addScaledVector(site.n, MOON_R);
  site.t1.copy(e).addScaledVector(site.n, -e.dot(site.n)).normalize();
  site.side.crossVectors(site.n, site.t1);
}
const KEYS = [
  () => ({ pos: V(0, 2.1, 9.6), tgt: V(0, 0, 0) }),                                                       // la planète
  () => ({ pos: T.clone().add(V(0.42, 0.42, 1.6).multiplyScalar(far())), tgt: T.clone().add(V(0, 0.16, 0)) }),                   // Tux
  () => ({ pos: site.L.clone().addScaledVector(site.n, 0.085 * far()).addScaledVector(site.t1, -0.36 * far()).addScaledVector(site.side, 0.13 * far()),
           tgt: site.L.clone().addScaledVector(site.n, 0.07).addScaledVector(site.t1, 0.12), up: site.n.clone() }),              // l'atterrisseur, la Terre au-dessus de l'horizon
  ...[OBJ.oak, OBJ.term, OBJ.rack].map((o) => () => { const m = innerWidth <= 760;                                  // caméra, terminal, baie
    // téléphone : l'objet descend au milieu de l'écran, entre le texte qui s'en va en haut et celui qui arrive en bas
    return { pos: o.O.clone().addScaledVector(o.d, m ? o.Dm : o.D), tgt: o.O.clone().add(V(0, m ? o.lookM + 0.19 * o.Dm : o.look, 0)) }; }),
  () => ({ pos: V(5.3, 1.7, 6.5), tgt: V(0, 0, 0) }),                                                      // côté nuit, lumières des villes
];
const sections = [...document.querySelectorAll("[data-k]")];
let anchors = [];
function measure() { const vh = H || innerHeight; anchors = sections.map((s, i) => (i === 0 ? 0 : s.offsetTop - vh * 0.12)); }
function progress() {
  const y = scrollY; let i = 0; while (i < anchors.length - 1 && y >= anchors[i + 1]) i++;
  if (i >= anchors.length - 1) return anchors.length - 1;
  const t = (y - anchors[i]) / (anchors[i + 1] - anchors[i]);
  const k = THREE.MathUtils.clamp((t - 0.15) / 0.7, 0, 1); // un temps d'arrêt sur chaque objet
  return i + k * k * k * (k * (k * 6 - 15) + 10);
}
const tmp = { a: V(), b: V(), c: V(), d: V() };
function bezier(p0, p1, t, out) {
  const mid = tmp.a.copy(p0).add(p1).multiplyScalar(0.5); const dist = p0.distanceTo(p1);
  const lift = tmp.b.copy(mid).normalize().multiplyScalar(dist * 0.28).add(V(0, dist * 0.08, 0)); // passer au large de la Terre
  const c1 = tmp.c.copy(p0).lerp(p1, 0.33).add(lift), c2 = tmp.d.copy(p0).lerp(p1, 0.67).add(lift);
  const u = 1 - t;
  return out.copy(p0).multiplyScalar(u * u * u).addScaledVector(c1, 3 * u * u * t).addScaledVector(c2, 3 * u * t * t).addScaledVector(p1, t * t * t);
}

// ---------- Pointeur : survol, glisser pour tourner, roches repoussées ----------
const pointer = { ndc: new THREE.Vector2(), active: false };
const ray = new THREE.Raycaster();
const drag = { on: false, x: 0, y: 0, vx: 0, vy: 0, yaw: 0, pitch: 0.12, tuxYaw: -0.35, landerYaw: 0.6, objYaw: [0, 0, 0] };
const label = document.getElementById("label");
let P = 0, hoverEarth = false, hoverProject = null;
addEventListener("pointermove", (e) => {
  pointer.ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); pointer.active = e.pointerType === "mouse";
  if (!drag.on) return;
  const k = 4 / Math.max(innerWidth, 900); // même sensibilité au doigt et à la souris
  const dx = (e.clientX - drag.x) * k, dy = (e.clientY - drag.y) * k * 0.6; drag.x = e.clientX; drag.y = e.clientY;
  drag.vx = dx * 60; drag.vy = dy * 60; applyDrag(dx, dy);
}, { passive: true });
document.addEventListener("pointerleave", () => (pointer.active = false));
function applyDrag(dx, dy) {
  const s = Math.round(P);
  if (s === 0) { drag.yaw += dx; drag.pitch = THREE.MathUtils.clamp(drag.pitch + dy, -0.5, 0.7); }
  else if (s === 1) drag.tuxYaw += dx; else if (s === 2) drag.landerYaw += dx; else if (s >= 3 && s <= 5) drag.objYaw[s - 3] += dx;
}
canvas.addEventListener("pointerdown", (e) => {
  const s = Math.round(P); if (Math.abs(P - s) > 0.2) return;
  if (s === 0 && !hoverEarth && !hoverProject && e.pointerType === "mouse") return;
  drag.on = true; drag.x = drag.x0 = e.clientX; drag.y = drag.y0 = e.clientY; drag.vx = drag.vy = 0; canvas.setPointerCapture(e.pointerId); document.body.classList.add("dragging");
});
const GOTO = { "Lunar Lander": "rl" }; // un clic sur cet astéroïde mène à sa section
const end = (e) => {
  if (drag.on && hoverProject && GOTO[hoverProject.name] && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6)
    document.getElementById(GOTO[hoverProject.name]).scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
  drag.on = false; document.body.classList.remove("dragging");
};
canvas.addEventListener("pointerup", end); canvas.addEventListener("pointercancel", end);
addEventListener("keydown", (e) => { // au clavier : flèches gauche/droite quand la scène a le focus
  if (document.activeElement !== canvas) return;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") { applyDrag(e.key === "ArrowLeft" ? -0.3 : 0.3, 0); e.preventDefault(); }
});

// ---------- Cadrage ----------
let W = 0, H = 0;
function layout() {
  // Téléphone : le canvas fait 100lvh, fixe. Suivre innerHeight recréait le tampon de dessin à chaque image
  // pendant que la barre d'adresse se repliait au défilement.
  const w = light ? canvas.clientWidth : innerWidth, h = light ? canvas.clientHeight : innerHeight;
  if (W === w && H === h) return; W = w; H = h; diag?.resized();
  renderer.setPixelRatio(governor ? governor.ratio : Math.min(devicePixelRatio, 1.5)); renderer.setSize(W, H, false);
  starMat.uniforms.pr.value = renderer.getPixelRatio();
  camera.aspect = W / H;
  if (W > 760) { camera.fov = 36; camera.setViewOffset(W, H, -W * 0.17, 0, W, H); }
  else { camera.fov = 46; camera.setViewOffset(W, H, 0, H * 0.23, W, H); }
  camera.updateProjectionMatrix(); measure();
}
addEventListener("resize", layout); layout();
addEventListener("load", measure);

// ---------- Index des sections ----------
const idx = [...document.querySelectorAll(".index a")];
let lastSec = -1;

// ---------- Boucle ----------
const clock = new THREE.Clock(); let simT = 0;
const dummy = new THREE.Object3D(), q = new THREE.Quaternion(), closest = V(), push = V(), wp = V();
const camPos = V(), camTgt = V(), ka = V(), kb = V();
const ft = (window.__ft = []);
let waved = false, landT = null, landerSeen = false, raf = 0;

// Préchauffage après la première vue : programmes compilés (avec et sans ombres), puis chaque étape dessinée une fois,
// juste avant l'image réelle qui la recouvre. Ni compilation ni envoi de géométrie au moment d'arriver sur un objet.
const warmQueue = [];
function warm(k) {
  const K = KEYS[k](); camera.position.copy(K.pos); camera.up.copy(K.up || UP); camera.lookAt(K.tgt);
  const o = k >= 3 && k <= 5 ? SKILLS[k - 3][0] : null;
  const was = o && [o.m.root.visible, o.m.root.scale.x];
  if (o) { o.m.root.visible = true; o.m.root.scale.setScalar(o.s); }
  const tuxWas = [tuxSpin.visible, tuxSpin.scale.x]; if (k === 1) { tuxSpin.visible = true; tuxSpin.scale.setScalar(1); }
  const shadow = sunLight.castShadow; sunLight.castShadow = !light;
  sunLight.target.position.copy(K.tgt); sunLight.position.copy(K.tgt).addScaledVector(SUN, 5); sunLight.target.updateMatrixWorld();
  renderer.render(scene, camera);
  sunLight.castShadow = shadow;
  if (o) { o.m.root.visible = was[0]; o.m.root.scale.setScalar(was[1]); }
  tuxSpin.visible = tuxWas[0]; tuxSpin.scale.setScalar(tuxWas[1]);
}
// Téléphone : objets, textures, programmes et premier dessin de chaque étape, tout avant la fin de la barre.
async function prepareLight() {
  SKILLS.forEach((_, n) => build(n));
  await Promise.race([Promise.all(assets), new Promise((ok) => setTimeout(ok, 10000))]);
  loading.done("scene", 0.2);
  // reflets secondaires des matériaux « physiques » : coûteux par pixel, presque invisibles à cette taille
  scene.traverse((o) => { for (const m of [o.material].flat()) if (m?.isMeshPhysicalMaterial) m.clearcoat = m.sheen = m.iridescence = m.anisotropy = 0; });
  await renderer.compileAsync(scene, camera);
  loading.done("scene", 0.4);
  warmQueue.push(1, 2, 3, 4, 5, 6, 0);
}
async function prepare() {
  const pause = () => new Promise((ok) => setTimeout(ok, 120));
  for (let n = 0; n < SKILLS.length; n++) { await pause(); build(n); }
  await pause();
  const shadow = sunLight.castShadow, compiled = [];
  for (const on of [true, false]) { sunLight.castShadow = on; compiled.push(renderer.compileAsync(scene, camera)); }
  sunLight.castShadow = shadow;
  await Promise.all(compiled);
  warmQueue.push(1, 2, 3, 4, 5);
}

let frames = 0;
function frame(now) {
  raf = requestAnimationFrame(frame);
  const raw = clock.getDelta(), dt = Math.min(raw, 0.05); if (params.has("perf")) ft.push(dt);
  if (document.hidden) return;
  if (governor && governor.frame(raw * 1000)) { W = 0; }
  layout();
  // une étape par image sur téléphone (canvas encore masqué), une toutes les six ailleurs ; l'image réelle la recouvre
  if (warmQueue.length && (light || ++frames % 6 === 0)) {
    warm(warmQueue.shift());
    if (light) { loading.done("scene", 1 - warmQueue.length * 0.08); if (!warmQueue.length) { loading.done("scene"); diag?.ready(); } }
  }
  const still = reduce; const adt = still ? 0 : dt; simT += adt;
  P = light ? snap(now) : progress();
  const sec = Math.round(P);
  if (sec !== lastSec) { idx.forEach((a, i) => a.toggleAttribute("aria-current", i === sec)); lastSec = sec; }

  // orbites
  moonState.phase += adt * 0.008;
  moon.position.set(Math.cos(moonState.phase) * MOON_ORBIT, 0, Math.sin(moonState.phase) * MOON_ORBIT).applyAxisAngle(V(1, 0, 0), MOON_INCL);
  landingSite();
  moon.quaternion.setFromUnitVectors(SITE_OBJ, site.n);
  lander.root.position.copy(site.L); lander.root.quaternion.setFromUnitVectors(V(0, 1, 0), site.n); lander.root.rotateY(drag.landerYaw);
  for (const p of PROJECTS) {
    const a = p.phase + simT * p.speed;
    if (p.body) {
      p.body.position.set(Math.cos(a) * p.radius, 0, Math.sin(a) * p.radius * (1 - p.ecc));
      p.body.rotation.x += adt * 0.5; p.body.rotation.y += adt * 0.7;
      const target = (hoverProject === p ? 1.6 : 1) * p.size; p.body.scale.setScalar(THREE.MathUtils.lerp(p.body.scale.x, target, 0.15));
      p.body.material.emissiveIntensity = hoverProject === p ? 0.6 : 0.12;
    }
    p.line.material.opacity = hoverProject === p ? 0.75 : 0.22;
  }
  relay.position.set(Math.cos(simT * 0.45 + 1) * 1.38, 0, Math.sin(simT * 0.45 + 1) * 1.38 * 0.98); relay.lookAt(sys.position);
  earth.rotation.y += adt * 0.03; earthU.cloudShift.value += adt * 0.0012;

  // glisser : la planète et ses orbites tournent, avec de l'inertie
  if (!drag.on) { drag.vx *= Math.pow(0.05, dt); drag.vy *= Math.pow(0.05, dt); applyDrag(drag.vx * dt, drag.vy * dt); if (!still) drag.yaw += adt * 0.04; drag.pitch += (0.12 - drag.pitch) * (1 - Math.pow(0.5, dt)); }
  sys.rotation.set(drag.pitch, drag.yaw, 0);
  tuxSpin.rotation.y = drag.tuxYaw + (still ? 0 : simT * 0.05);
  // vu de la Lune, Tux au loin se plaçait derrière le titre : il se réduit à rien autour de l'étape de l'atterrisseur
  tuxSpin.scale.setScalar(THREE.MathUtils.smoothstep(Math.abs(P - 2), 0.25, 0.5));
  tuxSpin.visible = tuxSpin.scale.x > 0.001;

  // Tux salue quand on arrive chez lui ; l'atterrisseur descend pendant le trajet vers la Lune
  if (P > 0.8 && P < 1.3 && !waved) { tux.wave(simT); waved = true; }
  if (P < 0.5 || P > 1.6) waved = false;
  tux.update(simT, still);
  // l'atterrisseur attend en vol stationnaire, puis se pose sous nos yeux quand la caméra arrive
  if (Math.abs(P - 2) < 0.12 && landT === null) landT = simT;
  if (P < 1.4 || P > 2.6) landT = null;
  if (Math.abs(P - 2) < 1.5 || !landerSeen) { lander.update(simT, still ? 1 : landT === null ? 0 : THREE.MathUtils.clamp((simT - landT) / 4, 0, 1), still); landerSeen = true; }

  // caméra de profondeur, terminal, baie : animés seulement à proximité
  // chacun n'existe qu'autour de son étape : vu de la Lune ou de Tux, rien ne se glisse derrière le texte
  SKILLS.forEach(([o], n) => {
    const dist = Math.abs(P - 3 - n);
    if (dist < 1.2) build(n);
    if (!o.m) return;
    const v = 1 - THREE.MathUtils.smoothstep(dist, 0.75, 1.0);
    o.m.root.rotation.y = o.yaw + drag.objYaw[n]; o.m.root.scale.setScalar(o.s * Math.max(v, 1e-4)); o.m.root.visible = v > 0.001;
  });
  if (Math.abs(P - 3) < 1.2) {
    let aim = null;
    if (pointer.active && sec === 3) { wp.copy(OBJ.oak.O).y += 0.42 * OBJ.oak.s * 2.3; wp.project(camera); aim = { x: (pointer.ndc.x - wp.x) / 0.6, y: (pointer.ndc.y - wp.y) / 0.6 }; }
    OBJ.oak.m.update(simT, adt, still, Math.abs(P - 3) < 0.3, aim);
  }
  if (Math.abs(P - 4) < 1.2) OBJ.term.m.update(simT, adt, still, Math.abs(P - 4) < 0.35);
  if (Math.abs(P - 5) < 1.2) OBJ.rack.m.update(simT, adt, still, Math.abs(P - 5) < 0.3, renderer.getPixelRatio());

  // caméra
  const i = Math.min(Math.floor(P), KEYS.length - 2), t = still ? Math.round(P - i) : P - i;
  const A = KEYS[i](), B = KEYS[i + 1]();
  bezier(A.pos, B.pos, t, camPos); camTgt.copy(A.tgt).lerp(B.tgt, t);
  camera.up.copy(A.up || UP).lerp(B.up || UP, t).normalize();
  // téléphone : pas de voyage, la caméra est déjà à l'étape et finit seulement de s'approcher
  if (light && !still) { const k = THREE.MathUtils.clamp((now - cutAt) / 320, 0, 1); camPos.addScaledVector(ka.subVectors(camPos, camTgt), 0.2 * (1 - k) ** 3); }
  camera.position.copy(camPos); camera.lookAt(camTgt);

  // ombres : seulement près de Tux ou de l'atterrisseur
  const focus = sec === 1 ? T : sec === 2 ? site.L : sec >= 3 && sec <= 5 ? [OBJ.oak, OBJ.term, OBJ.rack][sec - 3].F : null;
  sunLight.castShadow = !light && !!focus && Math.abs(P - sec) < 0.45;
  if (focus) { const sc = sunLight.shadow.camera, ext = [0, 0.55, 0.2, 0.42, 0.5, 0.55][sec]; sc.left = sc.bottom = -ext; sc.right = sc.top = ext; sc.near = 0.1; sc.far = 12; sc.updateProjectionMatrix();
    sunLight.target.position.copy(focus); sunLight.position.copy(focus).addScaledVector(SUN, 5); }
  else sunLight.position.copy(SUN).multiplyScalar(20);

  // survol (seulement face à la planète)
  hoverEarth = false; hoverProject = null;
  if (pointer.active && sec === 0 && P < 0.25) {
    ray.setFromCamera(pointer.ndc, camera);
    let best = Infinity;
    for (const p of PROJECTS) if (p.body) { p.body.getWorldPosition(wp); const d = ray.ray.distanceSqToPoint(wp); if (d < (p.size * 2.2) ** 2 && d < best) { best = d; hoverProject = p; } }
    if (!hoverProject) hoverEarth = ray.ray.intersectsSphere(new THREE.Sphere(V(0, 0, 0), 1.05));
  }
  earthU.hover.value += ((hoverEarth || drag.on && sec === 0 ? 1 : 0) - earthU.hover.value) * 0.12;
  document.body.classList.toggle("grab", hoverEarth || (!!hoverProject));
  if (hoverProject) { hoverProject.body.getWorldPosition(wp); wp.project(camera); label.textContent = hoverProject.name; label.style.opacity = 1;
    label.style.transform = `translate(${(wp.x * 0.5 + 0.5) * W + 14}px, ${(-wp.y * 0.5 + 0.5) * H - 10}px)`; label.style.color = "#" + HUE[hoverProject.hue].toString(16).padStart(6, "0"); }
  else label.style.opacity = 0;

  // vue de la Lune, la Terre est au-dessus du titre : ses roches ne passent pas derrière le paragraphe
  const beltOn = Math.abs(P - 2) > 0.5;
  for (const p of PROJECTS) if (p.body) p.body.visible = beltOn;
  if (rocks.belt) rocks.belt.visible = beltOn;
  // ceinture : les roches s'écartent du pointeur et reviennent doucement
  if (rocks.belt && beltOn) {
    const pushing = pointer.active && !still && P < 0.6; if (pushing) ray.setFromCamera(pointer.ndc, camera);
    const follow = 1 - Math.exp(-dt * 6), inv = sys.matrixWorld.clone().invert(); const localRay = pushing ? ray.ray.clone().applyMatrix4(inv) : null;
    rocks.data.forEach((r, n) => {
      const th = r.angle + simT * 0.6 / Math.pow(r.radius, 1.5);
      wp.set(Math.cos(th) * r.radius, r.height, Math.sin(th) * r.radius).add(r.offset);
      if (localRay) { localRay.closestPointToPoint(wp, closest); push.subVectors(wp, closest); const d = push.length(); if (d < 0.6 && d > 1e-4) push.multiplyScalar((0.6 - d) / d * 1.4); else push.set(0, 0, 0); r.offset.lerp(push, follow); }
      else r.offset.multiplyScalar(1 - follow);
      q.setFromAxisAngle(r.axis, simT * r.spin); dummy.position.copy(wp); dummy.quaternion.copy(q); dummy.scale.setScalar(r.scale); dummy.updateMatrix(); rocks.belt.setMatrixAt(n, dummy.matrix);
    });
    rocks.belt.instanceMatrix.needsUpdate = true;
  }

  starMat.uniforms.time.value = simT;
  renderer.render(scene, camera);
  diag?.frame(now, sec, W, H);
  if (!shown) { shown = true; if (light) prepareLight(); else { loading.done("scene"); prepare(); diag?.ready(); } }
}
let shown = false;

// Téléphone : une étape par section, atteinte dès que la section occupe le bas de l'écran.
let cut = 0, cutAt = -1e9;
function snap(now) {
  const line = scrollY + H * 0.35; // le nouveau texte commence juste à entrer
  let next = 0;
  while (next < sections.length - 1 && line >= sections[next + 1].offsetTop) next++;
  if (next < cut && line > sections[cut].offsetTop - 24) next = cut; // pas d'aller-retour sur la frontière
  if (next !== cut) {
    cut = next; cutAt = now;
    if (!reduce) canvas.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 260, easing: "ease-out" }); // masque le changement de ciel
  }
  return cut;
}
// onglet caché : la boucle s'arrête vraiment, et reprend sans à-coup
document.addEventListener("visibilitychange", () => {
  cancelAnimationFrame(raf);
  if (!document.hidden) { clock.getDelta(); raf = requestAnimationFrame(frame); }
});
measure(); raf = requestAnimationFrame(frame);

// Pour les vidéos de contrôle : où sont la Terre et un astéroïde à l'écran.
if (params.has("perf")) window.__probe = () => {
  const toPx = (v) => { v.project(camera); return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H }; };
  const a = PROJECTS.find((p) => p.body); const ap = a ? toPx(a.body.getWorldPosition(V())) : null;
  return { earth: toPx(V(0, 0, 0)), asteroid: ap, label: label.textContent, hover: hoverEarth, yaw: drag.yaw };
};

// Contrôle du cadrage : à chaque étape, où tombent la Terre, la Lune, Tux et les objets à l'écran.
if (params.has("probe")) window.__stops = (phases = [0]) => {
  const things = () => ({ earth: [V(0, 0, 0), 1.06], moon: [moon.position.clone(), MOON_R], tux: [T.clone().add(V(0, 0.15, 0)), 0.4], lander: [site.L.clone(), 0.09],
    oak: [OBJ.oak.O.clone().add(V(0, 0.25, 0)), 0.32], term: [OBJ.term.O.clone().add(V(0, 0.18, 0)), 0.42], rack: [OBJ.rack.O.clone().add(V(0, 0.2, 0)), 0.45] });
  const ph0 = moonState.phase, res = [];
  for (const dp of phases) {
    moonState.phase = ph0 + dp; moon.position.set(Math.cos(moonState.phase) * MOON_ORBIT, 0, Math.sin(moonState.phase) * MOON_ORBIT).applyAxisAngle(V(1, 0, 0), MOON_INCL); landingSite();
    const th = things();
    KEYS.forEach((key, k) => {
      const K = key(); camera.position.copy(K.pos); camera.up.copy(K.up || UP); camera.lookAt(K.tgt); camera.updateMatrixWorld();
      const row = { k, dp };
      for (const [name, [c, r]] of Object.entries(th)) {
        const v = c.clone().applyMatrix4(camera.matrixWorldInverse); if (-v.z < r * 0.5) { row[name] = "-"; continue; }
        const p = c.clone().project(camera), rp = r / (-v.z * Math.tan(camera.fov * Math.PI / 360)) * H / 2;
        const x = (p.x * 0.5 + 0.5) * W, y = (-p.y * 0.5 + 0.5) * H;
        if (x + rp < 0 || x - rp > W || y + rp < 0 || y - rp > H) { row[name] = "hors"; continue; }
        row[name] = [x - rp, y - rp, x + rp, y + rp].map(Math.round).join(",");
      }
      res.push(row);
    });
  }
  moonState.phase = ph0; return res;
};
if (params.has("probe")) window.__dbg = () => (SKILLS.forEach((_, n) => build(n)), { P, cam: camera.position.toArray().map((v) => +v.toFixed(2)), oak: { yaw: +oak.state.yaw.toFixed(2), pitch: +oak.state.pitch.toFixed(2) }, objs: [OBJ.oak, OBJ.term, OBJ.rack].map((o) => ({ vis: o.m.root.visible, s: +o.m.root.scale.x.toFixed(3), wp: o.m.root.getWorldPosition(V()).toArray().map((v) => +v.toFixed(2)), n: (() => { let c = 0; o.m.root.traverse((x) => x.isMesh && c++); return c; })() })), ratio: renderer.getPixelRatio() });
