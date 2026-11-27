// Lac : simple plan d'eau pour l'instant (surface lisse qui reflète le ciel). Barque, pêche et oiseaux viendront dans d'autres modules.
let mesh;
export default {
  name: 'water',
  init(ctx) {
    const { THREE, scene, terrain } = ctx, { LAKE, WATER_Y } = terrain;
    const geo = new THREE.CircleGeometry(LAKE.r + 22, 48); geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: '#16303a', roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0.86 });
    mesh = new THREE.Mesh(geo, mat); mesh.position.set(LAKE.x, WATER_Y, LAKE.z); mesh.receiveShadow = true; mesh.name = 'water'; mesh.renderOrder = 1;
    scene.add(mesh);
  },
  dispose(ctx) { if (mesh) { ctx.scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); mesh = null; } },
};
