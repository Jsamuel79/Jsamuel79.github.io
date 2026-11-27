// Quelques oiseaux dans le ciel : un seul maillage instancié (deux triangles par oiseau), battement d'ailes dans le shader.
import * as THREE from 'three';

const VERT = /* glsl */ `
uniform float uTime, uFogD;
varying float vFog;
void main() {
  vec3 p = position;
  float ph = float(gl_InstanceID) * 2.4;
  float glide = smoothstep(-0.2, 0.5, sin(uTime * 0.6 + ph * 1.7)); // bat des ailes puis plane
  p.y += abs(p.x) * (sin(uTime * 9.0 + ph) * 0.75 * glide + 0.18);
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = length(mv.xyz);
  vFog = 1.0 - exp(-uFogD * uFogD * d * d);
}`;
const FRAG = /* glsl */ `
uniform vec3 uCol, uFog; varying float vFog;
void main() {
  gl_FragColor = vec4(mix(uCol, uFog, vFog), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// flocks : [{ x, z, height, radius, speed, count }]
export function makeBirds(flocks, height) {
  const total = flocks.reduce((n, f) => n + f.count, 0);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.22, -0.62, 0, -0.08, 0, 0, -0.08, 0, 0, 0.22, 0, 0, -0.08, 0.62, 0, -0.08], 3));
  const material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, uniforms: { uTime: { value: 0 }, uFogD: { value: 0.004 }, uFog: { value: new THREE.Color() }, uCol: { value: new THREE.Color() } } });
  const mesh = new THREE.InstancedMesh(geo, material, total);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.name = 'birds';
  const birds = [];
  let i = 0;
  for (const f of flocks) for (let k = 0; k < f.count; k++, i++) birds.push({ f, base: height(f.x, f.z) + f.height, phase: (k / f.count) * 2.2 + Math.sin(i * 7.3) * 0.3, radius: f.radius * (0.8 + 0.4 * Math.abs(Math.sin(i * 3.1))), lift: Math.sin(i * 5.7) * 2.5 });
  const m = new THREE.Matrix4();
  function update(time, fogColor, fogDensity, light) {
    const u = material.uniforms;
    u.uTime.value = time % 600; u.uFogD.value = fogDensity; u.uFog.value.copy(fogColor); u.uCol.value.setRGB(0.012, 0.012, 0.016).multiplyScalar(light);
    for (let n = 0; n < birds.length; n++) {
      const b = birds[n], f = b.f, a = b.phase + (time * f.speed) / f.radius;
      const x = f.x + Math.cos(a) * b.radius + Math.sin(time * 0.05) * 14, z = f.z + Math.sin(a) * b.radius + Math.cos(time * 0.037) * 14;
      m.makeRotationY(Math.atan2(-Math.sin(a), Math.cos(a)));
      m.setPosition(x, b.base + b.lift + Math.sin(time * 0.7 + n) * 0.8, z);
      mesh.setMatrixAt(n, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  const dispose = () => { mesh.dispose(); geo.dispose(); material.dispose(); };
  return { mesh, update, dispose };
}
