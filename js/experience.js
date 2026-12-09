// The Three.js stage: flowing gradient background, a turntable bouquet of the
// world's most expensive flowers, sparkles, falling petals and a bloom pass.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { looseRosePetalGeometry, petalMaterial, lerp } from './flowers.js';
import { createBouquet } from './bouquet.js';

const TAU = Math.PI * 2;

const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const rand = (a, b) => a + Math.random() * (b - a);
// Raw sRGB triplet (no linear conversion) for shaders that blend in sRGB.
const srgb = (hex) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);

const BG_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const BG_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform vec2 uRes;
uniform float uEnergy;
uniform float uFocusY;
uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; uniform vec3 uC4;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = m * p; a *= 0.5; }
  return s;
}
void main() {
  vec2 uv = vUv;
  float asp = uRes.x / uRes.y;
  vec2 c = vec2(0.5, 1.0 - uFocusY);
  vec2 p = (uv - c) * vec2(asp, 1.0) * 2.0;
  float t = uTime * 0.05;
  // domain-warped silk
  vec2 q = vec2(fbm(p * 0.9 + vec2(0.0, t)), fbm(p * 0.9 + vec2(5.2, 1.3) - t));
  vec2 w = p + (q - 0.5) * 1.4;
  float f = fbm(w * 1.3 + vec2(1.7, 9.2) + t * 0.6);
  // drifting light blobs
  float T = uTime * 0.11;
  vec2 b1 = vec2(-0.55 + sin(T * 1.1) * 0.5, 0.35 + cos(T * 0.9) * 0.35);
  vec2 b2 = vec2(0.6 + cos(T * 0.8 + 1.0) * 0.45, -0.15 + sin(T * 1.2) * 0.4);
  vec2 b3 = vec2(sin(T * 0.7 + 2.0) * 0.5, 0.95 + cos(T * 0.6 + 1.0) * 0.25);
  vec2 b4 = vec2(cos(T * 0.5 + 4.0) * 0.6, -1.35 + sin(T * 0.7) * 0.2);
  float g1 = exp(-dot(w - b1, w - b1) * 1.1);
  float g2 = exp(-dot(w - b2, w - b2) * 1.5);
  float g3 = exp(-dot(w - b3, w - b3) * 2.6);
  float g4 = exp(-dot(w - b4, w - b4) * 1.4);
  vec3 col = uC0;
  col = mix(col, uC1, smoothstep(0.25, 0.85, f));
  col += uC2 * g1 * (0.34 + 0.26 * f);
  col += uC3 * g2 * (0.15 + 0.12 * uEnergy) * (0.5 + 0.9 * f);
  col += uC4 * g3 * (0.06 + 0.08 * uEnergy);
  col += uC2 * g4 * 0.26;
  // silky ribbons
  float rib = smoothstep(0.0, 0.5, sin((w.x + w.y * 0.6 + f * 2.2) * 3.2 + t * 4.0) * 0.5 + 0.5) * smoothstep(0.35, 0.8, f);
  col += uC3 * rib * 0.04 * (1.0 + uEnergy);
  float d = length((uv - c) * vec2(asp, 1.0));
  col += uC3 * exp(-d * d * 7.0) * (0.1 + 0.1 * uEnergy);
  float vig = smoothstep(1.35, 0.15, length((uv - vec2(0.5, 0.6)) * vec2(min(asp, 1.2) + 0.25, 1.0)));
  col *= mix(0.25, 1.0, vig);
  col *= mix(0.55, 1.0, smoothstep(0.0, 0.45, uv.y));
  // colours are authored in sRGB; convert to linear for the renderer
  gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
}
`;

const SPARK_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute vec3 aColor;
uniform float uTime;
uniform float uPx;
uniform float uBoost;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec3 p = position;
  float sp = 0.06 + aPhase * 0.09;
  p.y = mod(p.y + uTime * sp + 3.5, 7.0) - 3.5;
  p.x += sin(uTime * 0.35 + aPhase * 6.2831) * 0.18;
  p.z += cos(uTime * 0.28 + aPhase * 4.0) * 0.18;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.5 + 0.5 * sin(uTime * (1.2 + aPhase * 2.4) + aPhase * 40.0);
  gl_PointSize = aSize * uPx * (10.0 / -mv.z) * (0.55 + 0.6 * tw) * (1.0 + uBoost * 0.7);
  vColor = aColor;
  vAlpha = (0.2 + 0.8 * tw) * smoothstep(3.5, 2.5, abs(p.y));
}
`;

const SPARK_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
uniform float uBoost;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float core = smoothstep(0.5, 0.0, d);
  core *= core;
  float star = max(0.0, 1.0 - abs(c.x) * 14.0) * max(0.0, 1.0 - abs(c.y) * 2.2)
             + max(0.0, 1.0 - abs(c.y) * 14.0) * max(0.0, 1.0 - abs(c.x) * 2.2);
  float a = (core + star * 0.4) * vAlpha;
  gl_FragColor = vec4(vColor * (1.5 + uBoost * 2.5), a);
}
`;

export async function createExperience(canvas, opts = {}) {
  const reduced = !!opts.reducedMotion;

  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
  });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor('#050103', 1);
  // 1.75x is visually indistinguishable from 2-3x on phones and much cheaper.
  let dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(dpr);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#0a0105', 7.2, 11.5);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 80);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.22;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight('#ffd6e4', '#1a0510', 0.32);
  const key = new THREE.DirectionalLight('#fff1f5', 1.7);
  key.position.set(2.5, 4, 6);
  const rim = new THREE.DirectionalLight('#ff2d6a', 3.4);
  rim.position.set(-3, 2, -4);
  const rim2 = new THREE.DirectionalLight('#ff7aa8', 1.8);
  rim2.position.set(3.5, -1, -3);
  scene.add(hemi, key, rim, rim2);

  /* ---------------- background ---------------- */
  const bgUniforms = {
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uEnergy: { value: 0 },
    uFocusY: { value: 0.3 },
    uC0: { value: srgb('#050103') },
    uC1: { value: srgb('#1e0510') },
    uC2: { value: srgb('#8a0a2c') },
    uC3: { value: srgb('#e0245e') },
    uC4: { value: srgb('#ff9cc0') },
  };
  const bgScene = new THREE.Scene();
  const bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  bgScene.add(new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({ uniforms: bgUniforms, vertexShader: BG_VERT, fragmentShader: BG_FRAG, depthTest: false, depthWrite: false }),
  ));
  const canHalfFloat = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  const rtType = canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const bgRT = new THREE.WebGLRenderTarget(4, 4, { type: rtType, depthBuffer: false });
  scene.background = bgRT.texture;

  /* ---------------- flowers ---------------- */
  const glow = { value: 1 };
  const bouquet = createBouquet(glow);
  const sway = new THREE.Group();
  sway.add(bouquet.root);
  scene.add(sway);

  /* ---------------- sparkles ---------------- */
  const SPARKS = reduced ? 100 : 200;
  const sGeo = new THREE.BufferGeometry();
  const sPos = new Float32Array(SPARKS * 3);
  const sSize = new Float32Array(SPARKS);
  const sPhase = new Float32Array(SPARKS);
  const sCol = new Float32Array(SPARKS * 3);
  const palette = ['#ff4f8b', '#ffb3cc', '#ffffff', '#ff2a5f', '#ffd6e3'].map((c) => new THREE.Color(c));
  for (let i = 0; i < SPARKS; i++) {
    sPos[i * 3] = rand(-3.6, 3.6);
    sPos[i * 3 + 1] = rand(-3.5, 3.5);
    sPos[i * 3 + 2] = rand(-3, 3.2);
    sSize[i] = Math.random() < 0.12 ? rand(3, 5) : rand(0.8, 2.4);
    sPhase[i] = Math.random();
    const c = palette[(Math.random() * palette.length) | 0];
    sCol.set([c.r, c.g, c.b], i * 3);
  }
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1));
  sGeo.setAttribute('aPhase', new THREE.BufferAttribute(sPhase, 1));
  sGeo.setAttribute('aColor', new THREE.BufferAttribute(sCol, 3));
  const sparkUniforms = { uTime: { value: 0 }, uPx: { value: 3 * dpr }, uBoost: { value: 0 } };
  const sparks = new THREE.Points(sGeo, new THREE.ShaderMaterial({
    uniforms: sparkUniforms, vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  sparks.frustumCulled = false;
  scene.add(sparks);

  /* ---------------- falling petals ---------------- */
  const AMBIENT = reduced ? 10 : 26;
  const BURST = reduced ? 40 : 120;
  const TOTAL = AMBIENT + BURST;
  const looseMat = petalMaterial({
    base: '#8a0b2c', mid: '#e0245e', tip: '#ff7aa3', edge: '#ffc2d4', edgeAmt: 0.5,
    rim: 0.6, rimColor: '#ff3d7f', sheenColor: '#ffb3cb',
  }, glow);
  const loose = new THREE.InstancedMesh(looseRosePetalGeometry(), looseMat, TOTAL);
  loose.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  loose.frustumCulled = false;
  scene.add(loose);
  const P = Array.from({ length: TOTAL }, (_, i) => ({
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(),
    spin: new THREE.Vector3(), alive: i < AMBIENT, burst: i >= AMBIENT, scale: 1, phase: Math.random() * TAU,
  }));
  const spawnAmbient = (p, initial) => {
    p.pos.set(rand(-2.8, 2.8), initial ? rand(-3, 3.5) : rand(3.4, 4.4), rand(-1.8, 1.6));
    p.vel.set(rand(-0.05, 0.05), rand(-0.42, -0.24), 0);
    p.rot.set(rand(0, TAU), rand(0, TAU), rand(0, TAU));
    p.spin.set(rand(-1.2, 1.2), rand(-1.2, 1.2), rand(-1.2, 1.2));
    p.scale = rand(0.7, 1.25);
  };
  P.forEach((p) => { if (p.alive) spawnAmbient(p, true); });
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpS = new THREE.Vector3();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);

  /* ---------------- burst ring ---------------- */
  const shock = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1, 96),
    new THREE.MeshBasicMaterial({ color: '#ff6f9c', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  shock.scale.setScalar(0.001); // stays 'visible' so its shader is compiled up front
  scene.add(shock);
  let shockT = -1;

  /* ---------------- post-processing ---------------- */
  // MSAA only on low-density screens; high-DPR phones don't need it.
  const samples = dpr >= 1.5 ? 0 : 4;
  const composerRT = new THREE.WebGLRenderTarget(4, 4, { type: rtType, samples });
  const composer = new EffectComposer(renderer, composerRT);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.45, 0.5, 0.8);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  let useComposer = !new URLSearchParams(location.search).has('nobloom');

  /* ---------------- state ---------------- */
  let mode = 'countdown';
  let angle = 0;
  const bloom = { value: 0, from: 0, to: 0.5, t0: 0, dur: 0.001 };
  let breathe = 1;
  let energy = 0;
  let energyTarget = 0;
  let distFactor = 1.08;
  let distTarget = 1;
  let clock = 0;
  let boost = 0;
  let keyBoost = 0;
  const layout = { dist: 8, focusY: 0.34, elev: 0.17, portrait: true, side: false, w: 1, h: 1 };
  // Short landscape phones put the text in the right-hand column (see styles.css),
  // so the bouquet is framed in the left half instead of behind the text.
  const sideMQ = window.matchMedia('(max-height: 480px) and (orientation: landscape)');
  let focusTarget = 0.34;
  function applyFocus() {
    bgUniforms.uFocusY.value = layout.focusY;
    camera.setViewOffset(layout.w, layout.h, layout.side ? layout.w * 0.25 : 0, layout.h * (0.5 - layout.focusY), layout.w, layout.h);
    camera.updateProjectionMatrix();
  }
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

  function bloomTo(v, dur) {
    bloom.from = bloom.value;
    bloom.to = v;
    bloom.t0 = clock;
    bloom.dur = Math.max(0.001, dur);
  }

  /* ---------------- interaction (drag to spin) ---------------- */
  const drag = { active: false, id: null, x: 0, start: 0 };
  canvas.addEventListener('pointerdown', (e) => {
    drag.active = true;
    drag.id = e.pointerId;
    drag.x = e.clientX;
    drag.start = angle;
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
    if (!drag.active || e.pointerId !== drag.id) return;
    const w = window.innerWidth;
    angle = Math.max(-1.2, Math.min(1.2, drag.start + ((e.clientX - drag.x) / w) * 2.4));
  });
  const endDrag = (e) => {
    if (!drag.active || (e && e.pointerId !== drag.id)) return;
    drag.active = false;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  /* ---------------- sizing ---------------- */
  // Resizing a canvas wipes it, so only touch the buffers when the size really
  // changed, and only at the start of a frame (never between render and display).
  let sizeKey = '';
  let pendingResize = false;
  const requestResize = () => { pendingResize = true; };
  function resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const aspect = w / h;
    const key = `${w}x${h}@${dpr}`;
    if (key !== sizeKey) {
      sizeKey = key;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
      bgRT.setSize(Math.ceil((w * dpr) / 3), Math.ceil((h * dpr) / 3));
    }
    bgUniforms.uRes.value.set(w, h);
    sparkUniforms.uPx.value = 3 * dpr * Math.min(1.25, Math.max(0.8, h / 800));

    const portrait = aspect < 0.85;
    const half = THREE.MathUtils.degToRad(camera.fov / 2);
    const needW = portrait ? 3.35 : 4.6;
    const needH = portrait ? 4.6 : 4.4;
    layout.dist = Math.max((needW / 2) / (Math.tan(half) * aspect), (needH / 2) / Math.tan(half));
    scene.fog.near = layout.dist * 0.92;
    scene.fog.far = layout.dist * 1.55;
    layout.portrait = portrait;
    layout.side = sideMQ.matches;
    layout.w = w;
    layout.h = h;
    camera.aspect = aspect;
    applyFocus();
  }
  resize();
  window.addEventListener('resize', requestResize);
  window.visualViewport?.addEventListener('resize', requestResize);

  /* ---------------- loop ---------------- */
  const target = new THREE.Vector3();
  const tmpV = new THREE.Vector3();
  let last = performance.now();
  let raf = 0;
  let perf = { frames: 0, acc: 0, warm: 0, level: 0 };
  // Resolves once a few frames are on screen, so the loader can hide the
  // one-off shader-compile stutter instead of showing it.
  let readyFrames = 20;
  let readyResolve = () => {};
  const ready = new Promise((r) => { readyResolve = r; });

  function updatePetals(dt) {
    for (let i = 0; i < TOTAL; i++) {
      const p = P[i];
      if (!p.alive) { loose.setMatrixAt(i, zero); continue; }
      if (p.burst) {
        p.vel.y -= 2.3 * dt;
        p.vel.multiplyScalar(Math.exp(-1.5 * dt));
        p.vel.x += Math.sin(clock * 1.7 + p.phase) * 0.6 * dt;
        p.pos.addScaledVector(p.vel, dt);
        if (p.pos.y < -4.2) p.alive = false;
      } else {
        p.pos.x += (p.vel.x + Math.sin(clock * 0.9 + p.phase) * 0.22) * dt;
        p.pos.y += p.vel.y * dt;
        p.pos.z += Math.cos(clock * 0.7 + p.phase) * 0.1 * dt;
        if (p.pos.y < -3.8) spawnAmbient(p, false);
      }
      p.rot.x += p.spin.x * dt;
      p.rot.y += p.spin.y * dt;
      p.rot.z += p.spin.z * dt;
      tmpQ.setFromEuler(p.rot);
      tmpS.setScalar(p.scale * 1.5);
      tmpM.compose(p.pos, tmpQ, tmpS);
      loose.setMatrixAt(i, tmpM);
    }
    loose.instanceMatrix.needsUpdate = true;
  }

  function burst() {
    const origin = sway.localToWorld(bouquet.center.clone());
    for (let i = AMBIENT; i < TOTAL; i++) {
      const p = P[i];
      p.alive = true;
      p.pos.copy(origin).add(tmpV.set(rand(-0.15, 0.15), rand(-0.1, 0.2), rand(-0.1, 0.15)));
      const a = rand(0, TAU);
      const up = rand(0.15, 1);
      const s = rand(1.8, 4.6);
      p.vel.set(Math.cos(a) * (1 - up * 0.5) * s, up * s * 0.95 + 0.6, Math.sin(a) * s * 0.55 + rand(0.4, 1.6));
      p.rot.set(rand(0, TAU), rand(0, TAU), rand(0, TAU));
      p.spin.set(rand(-4, 4), rand(-4, 4), rand(-4, 4));
      p.scale = rand(0.7, 1.5);
    }
    shock.position.copy(origin);
    shock.lookAt(camera.position);
    shockT = 0;
    boost = 1;
    keyBoost = 1;
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    clock += dt;
    if (pendingResize) {
      pendingResize = false;
      resize();
    }

    // bloom tween + gentle breathing while waiting
    const bt = Math.min(1, (clock - bloom.t0) / bloom.dur);
    bloom.value = lerp(bloom.from, bloom.to, easeInOut(bt));
    breathe = damp(breathe, mode === 'countdown' ? 1 : 0, 1.5, dt);
    const b = bloom.value + Math.sin(clock * 0.9) * 0.025 * breathe;
    bouquet.update(clock, b);

    // gentle sway; drag to turn the bouquet, it eases back when released
    if (!drag.active) angle = damp(angle, 0, 1.2, dt);
    sway.rotation.y = angle + Math.sin(clock * 0.23) * 0.2;
    sway.rotation.z = Math.sin(clock * 0.31) * 0.02;

    // camera
    energy = damp(energy, energyTarget, 1.2, dt);
    distFactor = damp(distFactor, distTarget, 1.4, dt);
    const ft = layout.portrait ? focusTarget : 0.38;
    if (Math.abs(layout.focusY - ft) > 0.0005) {
      layout.focusY = damp(layout.focusY, ft, 1.6, dt);
      applyFocus();
    }
    pointer.x = damp(pointer.x, pointer.tx, 2, dt);
    pointer.y = damp(pointer.y, pointer.ty, 2, dt);
    const dist = layout.dist * distFactor;
    target.set(0, 0.2, 0.3);
    const el = layout.elev + pointer.y * 0.04 + Math.sin(clock * 0.21) * 0.015;
    const az = pointer.x * 0.06 + Math.sin(clock * 0.17) * 0.03;
    camera.position.set(
      target.x + Math.sin(az) * Math.cos(el) * dist,
      target.y + Math.sin(el) * dist,
      target.z + Math.cos(az) * Math.cos(el) * dist,
    );
    camera.lookAt(target);

    // effects
    boost = damp(boost, 0, 1.6, dt);
    keyBoost = damp(keyBoost, 0, 2.2, dt);
    key.intensity = 1.7 + keyBoost * 3;
    glow.value = 1 + energy * 0.12 + boost * 0.9;
    sparkUniforms.uTime.value = clock;
    sparkUniforms.uBoost.value = boost + energy * 0.25;
    bgUniforms.uTime.value = clock;
    bgUniforms.uEnergy.value = Math.min(1.6, energy + boost * 0.6);
    bloomPass.strength = 0.42 + energy * 0.06 + boost * 0.4;
    if (shockT >= 0) {
      shockT += dt;
      const k = shockT / 1.4;
      const s = 0.2 + easeInOut(Math.min(1, k)) * 5.5;
      shock.scale.setScalar(s);
      shock.material.opacity = Math.max(0, 1 - k) * 0.9;
      if (k >= 1) { shockT = -1; shock.scale.setScalar(0.001); }
    }
    updatePetals(dt);

    // render
    renderer.setRenderTarget(bgRT);
    renderer.render(bgScene, bgCam);
    renderer.setRenderTarget(null);
    if (useComposer) composer.render(dt);
    else renderer.render(scene, camera);
    if (readyFrames > 0 && --readyFrames === 0) readyResolve();

    // adaptive quality: step down if the device is struggling
    perf.warm += dt;
    if (perf.warm > 3 && perf.level < 3) {
      perf.frames++;
      perf.acc += dt;
      if (perf.frames >= 90) {
        const avg = perf.acc / perf.frames;
        if (avg > 1 / 40) {
          perf.level++;
          if (perf.level === 1) dpr = Math.min(dpr, 1.5);
          else if (perf.level === 2) dpr = Math.min(dpr, 1.2);
          else useComposer = false;
          pendingResize = true;
        } else {
          perf.level = 3; // fast enough, stop measuring
        }
        perf.frames = 0;
        perf.acc = 0;
        perf.warm = 1.5;
      }
    }
  }

  // Compile shaders up front so the first bloom doesn't stutter.
  try {
    if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
  } catch { /* fall through: shaders compile on first render */ }

  return {
    ready,
    start() {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    },
    setMode(next, { instant = false } = {}) {
      mode = next;
      if (next === 'celebrate') {
        energyTarget = 1;
        distTarget = 1.06;
        focusTarget = 0.285;
        bloomTo(1, instant ? 0.001 : 3.4);
      } else {
        energyTarget = 0;
        distTarget = 1;
        focusTarget = 0.34;
        bloomTo(0.4, instant ? 0.001 : 3.6);
      }
    },
    burst,
    rebloom() {
      bloomTo(0.12, 0.9);
      setTimeout(() => bloomTo(1, 3.2), 950);
      setTimeout(burst, 2300);
    },
    stop() { cancelAnimationFrame(raf); },
  };
}
