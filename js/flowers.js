// Procedural models of three of the most expensive flowers in the world:
// the Juliet Rose, the Kadupul flower and the Gold of Kinabalu orchid.
// Every petal is a parametric surface with a "closed" and an "open" shape
// (stored as a morph target) so the flowers can bloom on the GPU.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const GOLDEN = 2.399963229728653;

export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smooth = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
export const lerp = (a, b, t) => a + (b - a) * t;

// Half-width outline of a petal along its length (v: 0 = base, 1 = tip).
export const PROFILES = {
  round: (v) => {
    const c = 0.6;
    if (v < c) return 0.16 + 0.84 * Math.pow(v / c, 0.62);
    const k = (v - c) / (1 - c);
    return Math.sqrt(Math.max(0, 1 - k * k));
  },
  lance: (v) => Math.pow(Math.sin(Math.PI * Math.pow(v, 0.8)), 0.85) * (1 - 0.1 * v) + 0.05 * (1 - v),
  oval: (v) => Math.pow(Math.sin(Math.PI * Math.pow(v, 0.72)), 0.6) + 0.08 * (1 - v),
  leaf: (v) => Math.pow(Math.sin(Math.PI * Math.pow(v, 0.7)), 0.9),
};

function surfacePoint(u, v, P, S, out) {
  const hw = P.profile(v) * P.width;
  let x = u * hw;
  let y = v * P.length;
  let z = 0;
  // Cupping across the width: edges fold toward -Z (the flower's centre).
  z -= (S.cup || 0) * (x * x) / P.width;
  // Bend along the length (negative = tip leans inward).
  z += (S.bend || 0) * v * v * P.length;
  // Tip curling outward.
  const c = smooth(0.45, 1.0, v);
  z += (S.curl || 0) * c * c * P.length;
  y -= Math.abs(S.curl || 0) * c * c * c * P.length * 0.35;
  // Edges rolling back.
  z += (S.edge || 0) * Math.pow(Math.abs(u), 3) * smooth(0.2, 1, v) * P.width;
  // A soft ruffle so no two petals look identical.
  z += (S.ruffle || 0) * Math.sin(u * 7.0 + P.seed) * u * u * v * v * P.width;
  // Twist around the length axis (orchid petals).
  if (S.twist) {
    const a = S.twist * v;
    const cx = x, cz = z;
    x = cx * Math.cos(a) - cz * Math.sin(a);
    z = cx * Math.sin(a) + cz * Math.cos(a);
  }
  out.set(x, y, z);
}

function buildSurface(P, S) {
  const su = P.segU ?? 12;
  const sv = P.segV ?? 16;
  const pos = new Float32Array((su + 1) * (sv + 1) * 3);
  const uv = new Float32Array((su + 1) * (sv + 1) * 2);
  const p = new THREE.Vector3();
  let k = 0, q = 0;
  for (let j = 0; j <= sv; j++) {
    const v = j / sv;
    for (let i = 0; i <= su; i++) {
      const u = -1 + (2 * i) / su;
      surfacePoint(u, v, P, S, p);
      pos[k++] = p.x; pos[k++] = p.y; pos[k++] = p.z;
      uv[q++] = i / su; uv[q++] = v;
    }
  }
  const index = [];
  for (let j = 0; j < sv; j++) {
    for (let i = 0; i < su; i++) {
      const a = j * (su + 1) + i;
      const b = a + 1;
      const c = a + (su + 1);
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Petal geometry whose base shape is `closed` and morph target 0 is `open`. */
export function makePetalGeometry(P, closed, open) {
  const g = buildSurface(P, closed);
  if (open) {
    const o = buildSurface(P, open);
    g.morphAttributes.position = [o.getAttribute('position')];
    g.morphAttributes.normal = [o.getAttribute('normal')];
    o.dispose();
  }
  g.computeBoundingSphere();
  return g;
}

const PETAL_PARS = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uMid;
uniform vec3 uTip;
uniform vec3 uEdge;
uniform float uEdgeAmt;
uniform float uRim;
uniform vec3 uRimColor;
uniform vec3 uStripeColor;
uniform float uStripeFreq;
uniform float uGlow;
float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

const PETAL_COLOR = /* glsl */ `
{
  float pv = vUv.y;
  float pu = abs(vUv.x * 2.0 - 1.0);
  vec3 pc = mix(uBase, uMid, smoothstep(0.0, 0.42, pv));
  pc = mix(pc, uTip, smoothstep(0.48, 1.0, pv));
  float pe = smoothstep(0.72, 1.0, max(pu, pv * 0.98));
  pc = mix(pc, uEdge, pe * uEdgeAmt);
  float vein = pow(abs(sin(vUv.x * 46.0)), 12.0) * (1.0 - pv);
  pc *= 1.0 - vein * 0.14;
  #ifdef PETAL_STRIPES
    float st = smoothstep(0.5, 0.85, sin(vUv.x * uStripeFreq) * 0.5 + 0.5)
      * smoothstep(0.02, 0.22, pv) * (1.0 - smoothstep(0.82, 1.0, pv));
    pc = mix(pc, uStripeColor, st * 0.82);
  #endif
  #ifdef PETAL_SPOTS
    vec2 cell = vUv * vec2(4.0, 24.0);
    vec2 cid = floor(cell);
    vec2 cf = fract(cell) - 0.5 + (vec2(pHash(cid + 3.1), pHash(cid + 7.7)) - 0.5) * 0.35;
    float spot = smoothstep(0.34, 0.16, length(cf * vec2(1.0, 1.4)))
      * step(0.3, pHash(cid)) * (1.0 - smoothstep(0.3, 0.78, pv));
    pc = mix(pc, uStripeColor, spot);
  #endif
  diffuseColor.rgb = pc;
}
`;

const PETAL_RIM = /* glsl */ `
{
  float pf = clamp(1.0 - abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
  totalEmissiveRadiance += uRimColor * pow(pf, 2.4) * uRim * uGlow;
}
`;

/**
 * Velvet-like petal material. Colours are painted in the shader from the
 * petal UVs (base -> middle -> tip, with veins, stripes or spots), and a
 * fresnel rim makes petal edges catch the bloom pass.
 */
export function petalMaterial(o, glow) {
  // Standard (not Physical) material: the fresnel rim below gives the velvet
  // look, and skipping sheen/clearcoat keeps the shader cheap on phones.
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    roughness: o.clearcoat ? Math.min(o.roughness ?? 0.55, 0.3) : (o.roughness ?? 0.55),
    metalness: 0,
    envMapIntensity: o.env ?? 1,
  });
  m.defines = { USE_UV: '' };
  if (o.stripes) m.defines.PETAL_STRIPES = '';
  if (o.spots) m.defines.PETAL_SPOTS = '';
  const uniforms = {
    uBase: { value: new THREE.Color(o.base) },
    uMid: { value: new THREE.Color(o.mid) },
    uTip: { value: new THREE.Color(o.tip) },
    uEdge: { value: new THREE.Color(o.edge ?? o.tip) },
    uEdgeAmt: { value: o.edgeAmt ?? 0.4 },
    uRim: { value: o.rim ?? 0.4 },
    uRimColor: { value: new THREE.Color(o.rimColor ?? '#ff3d7f') },
    uStripeColor: { value: new THREE.Color(o.stripeColor ?? '#6a0620') },
    uStripeFreq: { value: o.stripeFreq ?? 60 },
    uGlow: glow,
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PETAL_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + PETAL_COLOR)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + PETAL_RIM)
      // A single NaN pixel (thin petals can interpolate to a zero normal) gets
      // smeared over the whole screen by the bloom pass as a black flash.
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n'
        + 'if (any(isnan(gl_FragColor)) || any(isinf(gl_FragColor))) gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);');
  };
  return m;
}

/**
 * A part that animates between a closed and an open pose.
 * base: fixed transform group; joint: animated rotation.x / scale; mesh: morphs.
 */
function makePart(parent, geometry, material, cfg) {
  const base = new THREE.Group();
  if (cfg.rotY) base.rotation.y = cfg.rotY;
  if (cfg.rotZ) base.rotation.z = cfg.rotZ;
  if (cfg.pos) base.position.set(...cfg.pos);
  const joint = new THREE.Group();
  if (cfg.offset) joint.position.set(...cfg.offset);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.scale.setScalar(cfg.scale ?? 1);
  joint.add(mesh);
  base.add(joint);
  parent.add(base);
  return {
    joint,
    mesh,
    from: cfg.from,
    to: cfg.to,
    sFrom: cfg.sFrom ?? 1,
    sTo: cfg.sTo ?? 1,
    delay: cfg.delay ?? 0,
    span: cfg.span ?? 1,
    morph: !!geometry.morphAttributes.position,
  };
}

function applyParts(parts, bloom) {
  for (const p of parts) {
    const b = smooth(0, 1, (bloom - p.delay) / p.span);
    p.joint.rotation.x = lerp(p.from, p.to, b);
    const s = lerp(p.sFrom, p.sTo, b);
    p.joint.scale.setScalar(s);
    if (p.morph) p.mesh.morphTargetInfluences[0] = b;
  }
}

export function stemMaterial() {
  return new THREE.MeshStandardMaterial({
    color: '#0e1d13',
    roughness: 0.4,
  });
}

export function makeStem(points, radius, material) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, 48, radius, 8, false);
  const mesh = new THREE.Mesh(geo, material);
  mesh.userData.curve = curve;
  return mesh;
}

/* ------------------------------------------------------------------ */
/* Juliet Rose                                                         */
/* ------------------------------------------------------------------ */
export function createRose(glow, o = {}) {
  const bouquet = !!o.bouquet;
  const root = new THREE.Group();
  const head = new THREE.Group();
  const spin = new THREE.Group();
  head.add(spin);
  root.add(head);
  head.rotation.x = bouquet ? Math.PI / 2 : 0.95; // face the viewer
  const parts = [];

  const petalMat = petalMaterial({
    base: '#1a0005', mid: '#8e0826', tip: '#e01e52', edge: '#ff7aa0', edgeAmt: 0.45,
    sheen: 0.55, sheenColor: '#ff2d5f', sheenRoughness: 0.5, rim: 0.32, rimColor: '#ff2a68',
    roughness: 0.6, env: 0.6,
  }, glow);
  const sepalMat = petalMaterial({
    base: '#07140b', mid: '#123a22', tip: '#1c4d2e', edge: '#2b6b42', edgeAmt: 0.2,
    sheenColor: '#ff7aa5', sheen: 0.3, rim: 0.15, rimColor: '#ff3d7f',
  }, glow);

  const innerMat = petalMaterial({
    base: '#160004', mid: '#6e0520', tip: '#c3123f', edge: '#ff6f9c', edgeAmt: 0.4,
    sheen: 0.55, sheenColor: '#ff2d5f', sheenRoughness: 0.5, rim: 0.3, rimColor: '#ff2a68',
    roughness: 0.6, env: 0.6,
  }, glow);
  const P = (len, wid, seed) => ({ profile: PROFILES.round, length: len, width: wid, seed, segU: 16, segV: 22 });
  const geoInner = makePetalGeometry(P(0.42, 0.3, 1.3),
    { cup: 1.6, bend: -0.38, ruffle: 0.05 },
    { cup: 1.15, bend: -0.18, curl: 0.08, edge: 0.15, ruffle: 0.08 });
  const geoMid = makePetalGeometry(P(0.42, 0.32, 2.1),
    { cup: 1.25, bend: -0.28, ruffle: 0.06 },
    { cup: 0.7, bend: 0.0, curl: 0.32, edge: 0.35, ruffle: 0.12 });
  const geoOuter = makePetalGeometry(P(0.42, 0.34, 3.7),
    { cup: 0.95, bend: -0.16, ruffle: 0.08 },
    { cup: 0.42, bend: 0.12, curl: 0.55, edge: 0.55, ruffle: 0.16 });

  const N = o.petals ?? 34;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const geo = t < 0.3 ? geoInner : t < 0.68 ? geoMid : geoOuter;
    parts.push(makePart(spin, geo, t < 0.42 ? innerMat : petalMat, {
      rotY: i * GOLDEN,
      offset: [0, -0.03 * t, 0.012 + 0.055 * t],
      scale: 0.5 + 0.82 * t,
      from: 0.05 + 0.14 * t,
      to: 0.12 + 1.32 * Math.pow(t, 1.35),
      delay: (1 - t) * 0.45,
      span: 0.55,
    }));
  }

  const sepalGeo = makePetalGeometry(
    { profile: PROFILES.lance, length: 0.36, width: 0.06, seed: 5, segU: 6, segV: 12 },
    { cup: 0.6, bend: -0.1 }, { cup: 0.3, bend: 0.25, curl: 0.4 });
  for (let i = 0; i < (bouquet ? 0 : 5); i++) {
    parts.push(makePart(spin, sepalGeo, sepalMat, {
      rotY: (i / 5) * TAU + 0.3,
      offset: [0, -0.04, 0.05],
      from: 0.35, to: 1.9, delay: 0, span: 0.6,
    }));
  }
  const hip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 14), stemMaterial());
  hip.scale.set(1, 0.8, 1);
  hip.position.y = -0.05;
  spin.add(hip);

  if (!bouquet) addRoseStem(root, glow);

  return {
    name: 'Juliet Rose',
    root, head, spin,
    update(time, bloom) {
      applyParts(parts, bloom);
      spin.rotation.y = time * 0.08 + (o.phase ?? 0);
      head.rotation.z = Math.sin(time * 0.6 + (o.phase ?? 0)) * 0.04;
    },
  };
}

function addRoseStem(root, glow) {
  const stemMat = stemMaterial();
  const stem = makeStem([[0, -0.05, -0.04], [0, -0.45, -0.32], [0, -1.3, -0.75], [0, -2.6, -1.05], [0, -4.2, -1.2]], 0.028, stemMat);
  root.add(stem);

  // Two leaves on the stem.
  const leafMat = petalMaterial({
    base: '#06120a', mid: '#0f2d1a', tip: '#17402a', edge: '#2a6a44', edgeAmt: 0.35,
    sheenColor: '#ff7aa5', sheen: 0.35, rim: 0.2, rimColor: '#ff4f8b', roughness: 0.4, clearcoat: 0.5,
  }, glow);
  const leafGeo = makePetalGeometry(
    { profile: PROFILES.leaf, length: 0.42, width: 0.16, seed: 9, segU: 10, segV: 14 },
    { cup: 0.25, bend: 0.12, ruffle: 0.08 });
  const curve = stem.userData.curve;
  [[0.32, 1], [0.48, -1]].forEach(([t, side]) => {
    const leaf = new THREE.Mesh(leafGeo, leafMat);
    const p = curve.getPoint(t);
    leaf.position.copy(p);
    leaf.rotation.set(-0.5, side * 0.6, side * -1.1);
    root.add(leaf);
  });
}

/* ------------------------------------------------------------------ */
/* Kadupul flower (Epiphyllum oxypetalum) — blooms only at night        */
/* ------------------------------------------------------------------ */
export function createKadupul(glow, o = {}) {
  const bouquet = !!o.bouquet;
  const root = new THREE.Group();
  const head = new THREE.Group();
  const spin = new THREE.Group();
  head.add(spin);
  root.add(head);
  head.rotation.x = bouquet ? Math.PI / 2 : 0.95;
  const parts = [];

  const sepalMat = petalMaterial({
    base: '#4a0618', mid: '#c41d4c', tip: '#ff7aa3', edge: '#ffc2d4', edgeAmt: 0.35,
    sheenColor: '#ffb3cb', rim: 0.5, rimColor: '#ff3d7f',
  }, glow);
  const petalMat = petalMaterial({
    base: '#ffd0de', mid: '#fff1f5', tip: '#ffffff', edge: '#ffc4d6', edgeAmt: 0.55,
    sheenColor: '#ffffff', sheen: 0.6, rim: 0.75, rimColor: '#ffd6e3', roughness: 0.6,
  }, glow);

  const sepalGeo = makePetalGeometry(
    { profile: PROFILES.lance, length: 0.6, width: 0.075, seed: 2, segU: 6, segV: 16 },
    { cup: 0.5, bend: -0.22 }, { cup: 0.25, bend: 0.15, curl: 0.5, edge: 0.2 });
  const midGeo = makePetalGeometry(
    { profile: PROFILES.oval, length: 0.55, width: 0.135, seed: 4, segU: 10, segV: 16 },
    { cup: 0.95, bend: -0.32, ruffle: 0.04 }, { cup: 0.42, bend: 0.06, curl: 0.25, edge: 0.15, ruffle: 0.1 });
  const innerGeo = makePetalGeometry(
    { profile: PROFILES.oval, length: 0.45, width: 0.15, seed: 6, segU: 10, segV: 14 },
    { cup: 1.05, bend: -0.36 }, { cup: 0.7, bend: -0.12, curl: 0.1, ruffle: 0.06 });

  const ring = (count, geo, mat, cfg) => {
    for (let i = 0; i < count; i++) {
      parts.push(makePart(spin, geo, mat, {
        rotY: (i / count) * TAU + (cfg.phase ?? 0),
        offset: [0, cfg.y ?? 0, cfg.r],
        scale: 1 + Math.sin(i * 2.7) * 0.06,
        from: cfg.from, to: cfg.to + Math.sin(i * 1.9) * 0.06,
        delay: cfg.delay, span: cfg.span,
      }));
    }
  };
  const lite = bouquet ? 0.6 : 1;
  ring(Math.round(14 * lite), sepalGeo, sepalMat, { r: 0.07, y: -0.04, from: 0.14, to: 1.78, delay: 0.0, span: 0.6 });
  ring(Math.round(12 * lite), midGeo, petalMat, { r: 0.06, y: -0.02, phase: 0.26, from: 0.1, to: 1.05, delay: 0.15, span: 0.6 });
  ring(Math.round(10 * lite), innerGeo, petalMat, { r: 0.045, phase: 0.1, from: 0.05, to: 0.6, delay: 0.3, span: 0.6 });

  // Stamens: a fountain of fine white filaments with pale-gold anthers.
  const stamenGroup = new THREE.Group();
  spin.add(stamenGroup);
  const filamentMat = new THREE.MeshStandardMaterial({ color: '#fff4f7', emissive: '#ffd9e5', emissiveIntensity: 0.35, roughness: 0.4 });
  const antherMat = new THREE.MeshStandardMaterial({ color: '#ffe3b8', emissive: '#ffcf9e', emissiveIntensity: 0.6, roughness: 0.4 });
  const COUNT = 34;
  const filGeo = new THREE.CylinderGeometry(0.0035, 0.0045, 1, 5, 1);
  filGeo.translate(0, 0.5, 0);
  const filaments = new THREE.InstancedMesh(filGeo, filamentMat, COUNT + 1);
  const anthers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.011, 8, 6), antherMat, COUNT);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const pTop = new THREE.Vector3();
  for (let i = 0; i < COUNT; i++) {
    const a = i * GOLDEN;
    const len = 0.22 + ((i * 37) % 11) / 11 * 0.1;
    const tilt = 0.22 + ((i * 13) % 7) / 7 * 0.3;
    e.set(tilt, a, 0, 'YXZ');
    q.setFromEuler(e);
    s.set(1, len, 1);
    m.compose(new THREE.Vector3(0, 0, 0), q, s);
    filaments.setMatrixAt(i, m);
    pTop.set(0, len, 0).applyQuaternion(q);
    m.compose(pTop, new THREE.Quaternion(), new THREE.Vector3(1, 1.3, 1));
    anthers.setMatrixAt(i, m);
  }
  // The style, standing a little taller in the middle.
  m.compose(new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(1.6, 0.36, 1.6));
  filaments.setMatrixAt(COUNT, m);
  stamenGroup.add(filaments, anthers);
  const stigma = new THREE.Group();
  stigma.position.y = 0.36;
  const lobeGeo = new THREE.SphereGeometry(0.012, 8, 6);
  for (let i = 0; i < 9; i++) {
    const lobe = new THREE.Mesh(lobeGeo, filamentMat);
    const a = (i / 9) * TAU;
    lobe.position.set(Math.cos(a) * 0.022, 0.004, Math.sin(a) * 0.022);
    lobe.scale.set(2.2, 0.8, 1);
    lobe.rotation.y = -a;
    stigma.add(lobe);
  }
  stamenGroup.add(stigma);

  if (!bouquet) {
    root.add(makeStem([[0, -0.04, -0.03], [0, -0.5, -0.3], [0, -1.4, -0.7], [0, -2.7, -1.0], [0, -4.2, -1.15]], 0.032, stemMaterial()));
  }
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 0.14, 12), stemMaterial());
  base.position.y = -0.05;
  spin.add(base);

  return {
    name: 'Kadupul Flower',
    root, head, spin,
    update(time, bloom) {
      applyParts(parts, bloom);
      const sb = smooth(0.25, 0.95, bloom);
      stamenGroup.scale.setScalar(0.25 + 0.75 * sb);
      spin.rotation.y = -time * 0.06 + (o.phase ?? 0);
      head.rotation.z = Math.sin(time * 0.5 + 1.3 + (o.phase ?? 0)) * 0.045;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Gold of Kinabalu (Paphiopedilum rothschildianum) — a slipper orchid */
/* ------------------------------------------------------------------ */
export function createOrchid(glow, o = {}) {
  const bouquet = !!o.bouquet;
  const root = new THREE.Group();
  const head = new THREE.Group();
  root.add(head);
  head.rotation.x = bouquet ? 0 : -0.22; // face forward and a little up
  const parts = [];

  const dorsalMat = petalMaterial({
    base: '#5a0822', mid: '#f7c9d8', tip: '#fff3f7', edge: '#ffffff', edgeAmt: 0.35,
    stripes: true, stripeColor: '#8c0a2d', stripeFreq: 62,
    sheenColor: '#ffd1df', sheen: 0.5, rim: 0.5, rimColor: '#ff6f9c', roughness: 0.45,
  }, glow);
  const petalMat = petalMaterial({
    base: '#6e0c2a', mid: '#f08fb0', tip: '#ffd2e0', edge: '#ffe6ee', edgeAmt: 0.3,
    spots: true, stripeColor: '#4a0215',
    sheenColor: '#ffc0d4', sheen: 0.6, rim: 0.45, rimColor: '#ff4f8b', roughness: 0.5,
  }, glow);
  const pouchMat = petalMaterial({
    base: '#c21a4a', mid: '#7a0a26', tip: '#2a0310', edge: '#3a0516', edgeAmt: 0.2,
    stripes: true, stripeColor: '#3a0313', stripeFreq: 90,
    sheenColor: '#ff6f9c', sheen: 0.3, rim: 0.6, rimColor: '#ff2a68',
    roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12,
  }, glow);

  const dorsalGeo = makePetalGeometry(
    { profile: PROFILES.oval, length: 0.62, width: 0.27, seed: 3, segU: 12, segV: 16 },
    { cup: -0.9, bend: 0.2 }, { cup: -0.22, bend: -0.12, edge: -0.12, ruffle: 0.05 });
  parts.push(makePart(head, dorsalGeo, dorsalMat, {
    pos: [0, 0.06, -0.06], from: 0.85, to: -0.2, sFrom: 0.45, sTo: 1, delay: 0.05, span: 0.7,
  }));
  const synGeo = makePetalGeometry(
    { profile: PROFILES.oval, length: 0.42, width: 0.17, seed: 8, segU: 10, segV: 12 },
    { cup: -0.8 }, { cup: -0.3, bend: -0.1 });
  parts.push(makePart(head, synGeo, dorsalMat, {
    pos: [0, -0.04, -0.1], rotZ: Math.PI, from: -0.6, to: 0.25, sFrom: 0.4, sTo: 1, delay: 0.05, span: 0.7,
  }));

  const petalGeo = makePetalGeometry(
    { profile: PROFILES.lance, length: 0.88, width: 0.065, seed: 1, segU: 6, segV: 22 },
    { cup: 0.4, bend: 0.0, twist: 0.4 }, { cup: 0.25, bend: 0.06, curl: -0.08, twist: 1.3 });
  [1, -1].forEach((side) => {
    parts.push(makePart(head, petalGeo, petalMat, {
      pos: [side * 0.04, -0.02, -0.02], rotZ: -side * (Math.PI / 2 + 0.42),
      from: 1.1, to: 0.18, sFrom: 0.35, sTo: 1, delay: 0.12, span: 0.7,
    }));
  });

  // The slipper-shaped pouch.
  const pouchGeo = new THREE.SphereGeometry(1, 40, 28, 0, TAU, 0.62, Math.PI - 0.62);
  pouchGeo.scale(0.15, 0.23, 0.15);
  const pouchPivot = new THREE.Group();
  pouchPivot.position.set(0, -0.2, 0.09);
  const pouchJoint = new THREE.Group();
  const pouch = new THREE.Mesh(pouchGeo, pouchMat);
  pouch.rotation.x = 0.55;
  pouchJoint.add(pouch);
  pouchPivot.add(pouchJoint);
  head.add(pouchPivot);

  // Staminode shield above the pouch.
  const shieldGeo = makePetalGeometry(
    { profile: PROFILES.round, length: 0.12, width: 0.08, seed: 4, segU: 8, segV: 8 },
    { cup: -0.4 });
  const shield = new THREE.Mesh(shieldGeo, dorsalMat);
  shield.position.set(0, -0.08, 0.1);
  shield.rotation.x = -0.5;
  head.add(shield);

  if (!bouquet) {
    const stemMat = stemMaterial();
    root.add(makeStem([[0, -0.02, -0.12], [0, 0.2, -0.45], [0, -0.6, -0.8], [0, -2.2, -1.05], [0, -4.2, -1.2]], 0.026, stemMat));
    const ovary = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.028, 0.32, 10), stemMat);
    ovary.position.set(0, 0.02, -0.22);
    ovary.rotation.x = -1.1;
    root.add(ovary);
  }

  return {
    name: 'Gold of Kinabalu',
    root, head,
    update(time, bloom) {
      applyParts(parts, bloom);
      const pb = smooth(0.1, 0.8, bloom);
      pouchJoint.scale.setScalar(0.35 + 0.65 * pb);
      shield.scale.setScalar(0.3 + 0.7 * pb);
      head.rotation.z = Math.sin(time * 0.55 + 2.1 + (o.phase ?? 0)) * 0.05;
      head.rotation.y = Math.sin(time * 0.33 + (o.phase ?? 0)) * 0.12;
    },
  };
}

/** Small loose petal used for the falling-petal particles. */
export function looseRosePetalGeometry() {
  return makePetalGeometry(
    { profile: PROFILES.round, length: 0.13, width: 0.1, seed: 2, segU: 8, segV: 8 },
    { cup: 0.7, curl: 0.25, ruffle: 0.1 });
}
