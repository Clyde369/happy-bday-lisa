// A wrapped bouquet: Juliet roses, Kadupul flowers and Gold of Kinabalu
// orchids, with baby's breath, leaves, black satin wrap and a red ribbon.
// Each flower blooms on its own little delay so the bouquet blossoms in waves.
import * as THREE from 'three';
import {
  createRose, createKadupul, createOrchid, makePetalGeometry, petalMaterial, PROFILES,
  stemMaterial, makeStem, smooth,
} from './flowers.js';

const TAU = Math.PI * 2;
const BIND = new THREE.Vector3(0, -1.35, -0.05); // where the stems are tied
const RADIATE = new THREE.Vector3(0, -1.6, -1.1); // flowers face away from here
const VIEW = new THREE.Vector3(0, 0.35, 1).normalize();

// [type, x, y, z, scale, delay, extra]
const LAYOUT = [
  ['rose', 0.0, 0.32, 0.5, 1.0, 0.0, { petals: 24 }],
  ['rose', -0.72, 0.14, 0.24, 0.8, 0.08, { petals: 17 }],
  ['rose', 0.74, 0.2, 0.26, 0.78, 0.12, { petals: 17 }],
  ['rose', 0.14, 1.02, -0.1, 0.76, 0.16, { petals: 17 }],
  ['rose', 0.06, -0.42, 0.46, 0.6, 0.2, { petals: 14 }],
  ['rose', -1.02, 0.86, -0.36, 0.5, 0.3, { petals: 11, max: 0.42 }],
  ['kadupul', -0.6, 0.9, -0.02, 0.82, 0.1, {}],
  ['kadupul', 1.08, -0.3, -0.04, 0.66, 0.22, {}],
  ['orchid', 0.84, 0.96, -0.08, 0.74, 0.14, {}],
  ['orchid', -1.08, -0.26, 0.02, 0.7, 0.18, {}],
  ['rose', 1.12, 0.62, -0.42, 0.46, 0.34, { petals: 11, max: 0.38 }],
];

export function createBouquet(glow) {
  const root = new THREE.Group();
  const flowers = [];
  const stemMat = stemMaterial();

  LAYOUT.forEach(([type, x, y, z, scale, delay, extra], i) => {
    const opts = { bouquet: true, phase: i * 1.7, ...extra };
    const f = type === 'rose' ? createRose(glow, opts) : type === 'kadupul' ? createKadupul(glow, opts) : createOrchid(glow, opts);
    const pos = new THREE.Vector3(x, y, z);
    const dir = pos.clone().sub(RADIATE).normalize().lerp(VIEW, 0.45).normalize();
    const holder = new THREE.Group();
    holder.position.copy(pos);
    holder.lookAt(pos.clone().add(dir)); // +Z faces outward, no roll
    if (type !== 'orchid') f.root.rotation.z = i * 2.1;
    f.root.scale.setScalar(scale);
    holder.add(f.root);
    root.add(holder);
    flowers.push({ f, delay, max: extra.max ?? 1, holder });

    // Stem: leaves the head backwards, then bends down to the tie point.
    const back = pos.clone().addScaledVector(dir, -0.3 * scale);
    const mid = back.clone().lerp(BIND, 0.55);
    mid.z -= 0.08;
    const below = BIND.clone().add(new THREE.Vector3(x * 0.04, -0.9, z * 0.04));
    const stem = makeStem(
      [pos.clone().addScaledVector(dir, -0.04), back, mid, BIND.clone().add(new THREE.Vector3(x * 0.05, 0, 0)), below].map((v) => v.toArray()),
      0.022 + 0.008 * scale, stemMat,
    );
    root.add(stem);
  });

  /* leaves framing the bouquet */
  const leafMat = petalMaterial({
    base: '#050f08', mid: '#0e2a18', tip: '#173f28', edge: '#2a6a44', edgeAmt: 0.3,
    sheenColor: '#ff7aa5', sheen: 0.35, rim: 0.2, rimColor: '#ff4f8b', roughness: 0.4, clearcoat: 0.5,
  }, glow);
  const leafGeo = makePetalGeometry(
    { profile: PROFILES.leaf, length: 0.62, width: 0.2, seed: 9, segU: 10, segV: 14 },
    { cup: 0.3, bend: 0.18, ruffle: 0.08 });
  const LEAVES = [
    [-1.25, 0.25, -0.35, 1.9], [1.3, 0.1, -0.35, -1.9], [-0.9, 1.25, -0.5, 0.7], [0.95, 1.3, -0.5, -0.7],
    [-1.25, -0.55, -0.1, 2.4], [1.28, -0.62, -0.1, -2.4], [0.0, 1.45, -0.55, 0.05], [-0.4, -0.75, 0.3, 2.9], [0.5, -0.78, 0.3, -2.9],
  ];
  LEAVES.forEach(([x, y, z, roll], i) => {
    const leaf = new THREE.Mesh(leafGeo, leafMat);
    const base = new THREE.Vector3(x * 0.55, y * 0.55 - 0.2, z - 0.2);
    leaf.position.copy(base);
    leaf.rotation.set(-0.35, 0, roll);
    leaf.scale.setScalar(0.9 + (i % 3) * 0.12);
    root.add(leaf);
  });

  /* baby's breath: tiny glowing blossoms between the flowers */
  const BB = 170;
  const bbMat = new THREE.MeshStandardMaterial({ color: '#ffe6ee', emissive: '#ffb3cc', emissiveIntensity: 0.3, roughness: 0.6 });
  const babies = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.022, 0), bbMat, BB);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const p = new THREE.Vector3();
  const clusters = [[-1.0, 0.55, 0.0], [1.0, 0.55, 0.0], [-0.35, 1.25, -0.2], [0.55, -0.6, 0.35], [-0.6, -0.55, 0.35], [1.25, 0.15, -0.2], [-1.3, 0.1, -0.2], [0.45, 1.3, -0.3]];
  for (let i = 0; i < BB; i++) {
    const c = clusters[i % clusters.length];
    const a = Math.random() * TAU;
    const r = Math.pow(Math.random(), 0.6) * 0.26;
    p.set(c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r, c[2] + (Math.random() - 0.5) * 0.25);
    sc.setScalar(0.6 + Math.random() * 0.9);
    m.compose(p, q, sc);
    babies.setMatrixAt(i, m);
  }
  root.add(babies);

  /* wrap: black satin cone with a red lining, and a ribbon bow */
  const wrapGeo = new THREE.CylinderGeometry(1.2, 0.16, 1.9, 72, 10, true);
  const wp = wrapGeo.getAttribute('position');
  for (let i = 0; i < wp.count; i++) {
    const x = wp.getX(i), y = wp.getY(i), z = wp.getZ(i);
    const t = (y + 0.95) / 1.9; // 0 bottom, 1 top
    const ang = Math.atan2(x, z); // 0 = facing the viewer
    const front = Math.max(0, Math.cos(ang));
    const wave = Math.sin(ang * 6) * 0.06 + Math.sin(ang * 11 + 1.3) * 0.025;
    // Lower the front so the flowers show, ruffle the rim, flare the paper.
    const drop = Math.pow(front, 1.6) * 0.75 * t * t;
    const flare = 1 + t * t * 0.18 + wave * t;
    wp.setXYZ(i, x * flare, y - drop + wave * t * 1.2, z * flare);
  }
  wrapGeo.computeVertexNormals();
  const wrapOuter = new THREE.Mesh(wrapGeo, new THREE.MeshStandardMaterial({
    color: '#070204', roughness: 0.32, metalness: 0.2, side: THREE.FrontSide,
  }));
  const wrapInner = new THREE.Mesh(wrapGeo, new THREE.MeshStandardMaterial({
    color: '#1c0006', roughness: 0.5, side: THREE.BackSide,
  }));
  const wrap = new THREE.Group();
  wrap.add(wrapOuter, wrapInner);
  wrap.position.set(0, -1.15, -0.25);
  wrap.rotation.x = 0.12;
  root.add(wrap);

  const ribbonMat = new THREE.MeshStandardMaterial({
    color: '#c3123f', roughness: 0.3,
  });
  const ribbon = new THREE.Group();
  ribbon.position.set(0, -1.62, -0.2);
  ribbon.rotation.x = 0.12;
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.05, 12, 64), ribbonMat);
  band.rotation.x = Math.PI / 2;
  band.scale.set(1, 1, 1.6);
  ribbon.add(band);
  const bow = new THREE.Group();
  bow.position.set(0, 0.02, 0.38);
  [-1, 1].forEach((side) => {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.045, 12, 40), ribbonMat);
    loop.position.set(side * 0.15, 0.03, 0);
    loop.scale.set(1, 0.62, 0.55);
    loop.rotation.set(0.2, side * 0.35, side * 0.3);
    bow.add(loop);
    const tail = new THREE.Mesh(
      makePetalGeometry({ profile: PROFILES.lance, length: 0.55, width: 0.08, seed: 3, segU: 4, segV: 12 }, { cup: 0.2, twist: side * 0.9, bend: 0.1 }),
      petalMaterial({ base: '#7a0a26', mid: '#c3123f', tip: '#e0245e', edge: '#ff8fb5', edgeAmt: 0.2, sheen: 1, rim: 0.3, roughness: 0.3, clearcoat: 0.8 }, glow),
    );
    tail.position.set(side * 0.04, -0.02, 0.02);
    tail.rotation.set(0.25, 0, Math.PI + side * 0.42);
    bow.add(tail);
  });
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), ribbonMat);
  knot.scale.set(1, 0.85, 0.7);
  bow.add(knot);
  ribbon.add(bow);
  root.add(ribbon);

  const center = new THREE.Vector3(0, 0.32, 0.5);

  return {
    root,
    center,
    update(time, bloom) {
      for (const { f, delay, max } of flowers) {
        const b = smooth(0, 1, (bloom - delay) / (1 - delay)) * max;
        f.update(time, b);
      }
      bbMat.emissiveIntensity = 0.12 + 0.3 * smooth(0.2, 0.9, bloom);
    },
  };
}
