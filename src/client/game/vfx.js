// Stylized High-Craft VFX & Brawl Weapon/Skill Rig Module for DODGE IT (Three.js r128)
// Cohesive voxel/editorial aesthetic: procedural noise shockwaves, normal-mapped
// ground crack decals, instanced voxel debris & sparks, volumetric dust plumes,
// ground contact AO, leap landing reticle, diegetic octagonal prime gauge,
// 3D voxel weapon view-models, grapple tether + anchor hook, and per-skill rigs.

const MAX_DEBRIS = 260;
const MAX_SPARKS = 180;
const MAX_CRACKS = 12;
const MAX_SHOCKWAVES = 28;
const MAX_PLUMES = 28;

export const THEME_VFX_PALETTES = {
  slate:  { crackTint: 0x334155, fissureGlow: 0x38BDF8, dust: 0xCBD5E1, debris: 0x64748B, spark: 0x7DD3FC, shockwave: 0x38BDF8, pitWall: 0x334155, pitRim: 0x94A3B8 },
  forest: { crackTint: 0x1E3A24, fissureGlow: 0x34D399, dust: 0xBBF7D0, debris: 0x4D7C0F, spark: 0x6EE7B7, shockwave: 0x34D399, pitWall: 0x2D4A2A, pitRim: 0x65A30D },
  sunset: { crackTint: 0x3B1A0E, fissureGlow: 0xFB923C, dust: 0xFED7AA, debris: 0xC2410C, spark: 0xFDE047, shockwave: 0xF97316, pitWall: 0x5C2412, pitRim: 0xF59E0B },
  office: { crackTint: 0x1E293B, fissureGlow: 0xFBBF24, dust: 0xF1F5F9, debris: 0x94A3B8, spark: 0xFEF08A, shockwave: 0xFBBF24, pitWall: 0x334155, pitRim: 0xCBD5E1 },
  city:   { crackTint: 0x18181B, fissureGlow: 0xE879F9, dust: 0xC4B5FD, debris: 0x475569, spark: 0x22D3EE, shockwave: 0xE879F9, pitWall: 0x1E1B4B, pitRim: 0x38BDF8 }
};

const SHOCKWAVE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SHOCKWAVE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uHotColor;
  uniform float uProgress;
  uniform float uAlpha;
  uniform float uSeed;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = p * 2.07 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float ang = atan(p.y, p.x);
    float n = fbm(vec2(ang * 3.8 + uSeed, r * 6.5 - uProgress * 4.5));
    float radialStreaks = fbm(vec2(ang * 10.0 - uSeed * 1.7, r * 2.0));

    float outer = mix(0.24, 0.94, uProgress);
    float width = mix(0.22, 0.075, uProgress);
    float band = 1.0 - smoothstep(0.0, width, abs(r - (outer + (n - 0.5) * 0.09)));

    float trail = smoothstep(outer - 0.36, outer, r) * (1.0 - smoothstep(outer - 0.02, outer + 0.06, r));
    trail *= (0.45 + 0.75 * radialStreaks) * 0.55;

    float crest = pow(band, 2.2);
    float dissolveMask = smoothstep(uProgress * 1.12 - 0.16, uProgress * 1.12 + 0.14, n * 0.85 + band * 0.45);
    float fade = (1.0 - smoothstep(0.55, 1.0, uProgress)) * uAlpha;

    float density = (band + trail) * dissolveMask * fade;
    if (density < 0.015) discard;

    vec3 col = mix(uColor, uHotColor, clamp(crest * 1.25 + (1.0 - uProgress) * 0.25, 0.0, 1.0));
    gl_FragColor = vec4(col * (1.0 + crest * 0.75), clamp(density, 0.0, 1.0));
  }
`;

const RETICLE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uPulse;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(41.7, 289.1))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float ang = atan(p.y, p.x);

    float outerRing = 1.0 - smoothstep(0.0, 0.055, abs(r - 0.90));
    float dashes = step(0.32, fract((ang + uTime * 1.6) * 2.546479));
    float innerRing = 1.0 - smoothstep(0.0, 0.04, abs(r - (0.35 + 0.12 * sin(uTime * 7.0))));
    float crossHair = (1.0 - smoothstep(0.0, 0.032, abs(p.x))) + (1.0 - smoothstep(0.0, 0.032, abs(p.y)));
    crossHair *= step(0.18, r) * step(r, 0.82);

    float fillNoise = noise(p * 4.0 + vec2(uTime * 0.8, -uTime * 0.6));
    float fill = (1.0 - smoothstep(0.0, 0.92, r)) * (0.14 + 0.16 * uPulse + 0.10 * fillNoise);

    float a = clamp(outerRing * (0.55 + 0.45 * dashes) + innerRing * 0.65 + crossHair * 0.5 + fill, 0.0, 0.95);
    if (a < 0.02) discard;

    vec3 col = mix(uColor, vec3(1.0, 0.96, 0.82), clamp(outerRing * 0.6 + innerRing * 0.5, 0.0, 1.0));
    gl_FragColor = vec4(col * 1.2, a * (0.72 + 0.28 * uPulse));
  }
`;

// Diegetic 8-Segment Octagonal Ground Charge Gauge (replaces generic octahedron bubble)
const PRIME_GAUGE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uAccent;
  uniform float uTime;
  uniform float uProgress;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    // Octagonal distance metric (matches DODGE IT arena geometry!)
    vec2 ap = abs(p);
    float octR = max(max(ap.x, ap.y), (ap.x + ap.y) * 0.70710678);
    if (octR > 1.0) discard;

    float ang = atan(p.y, p.x); // -PI .. PI
    float normAng = (ang + 3.14159265) / 6.2831853; // 0 .. 1

    // 8 crisp segmented blocks with dark editorial gaps
    float segFrac = fract(normAng * 8.0);
    float segMask = step(0.11, segFrac) * step(segFrac, 0.89);

    float band = smoothstep(0.62, 0.65, octR) * (1.0 - smoothstep(0.84, 0.87, octR));
    float border = (smoothstep(0.58, 0.61, octR) * (1.0 - smoothstep(0.62, 0.65, octR)))
                 + (smoothstep(0.84, 0.87, octR) * (1.0 - smoothstep(0.88, 0.91, octR)));

    float filled = step(normAng, uProgress);
    float tickPulse = 0.78 + 0.22 * sin(uTime * 14.0);

    // Rotating corner chevron notches
    float rotAng = fract((normAng + uTime * 0.22) * 4.0);
    float outerNotch = smoothstep(0.89, 0.92, octR) * (1.0 - smoothstep(0.96, 0.99, octR))
                     * step(0.42, rotAng) * step(rotAng, 0.58);

    float alpha = 0.0;
    vec3 col = uColor;

    if (band > 0.01 && segMask > 0.5) {
      if (filled > 0.5) {
        col = mix(uColor, uAccent, 0.35 + 0.25 * tickPulse);
        alpha = 0.92;
      } else {
        col = vec3(0.08, 0.11, 0.18);
        alpha = 0.52;
      }
    }
    if (border > 0.01) {
      col = vec3(0.06, 0.08, 0.14);
      alpha = max(alpha, 0.85);
    }
    if (outerNotch > 0.01) {
      col = uAccent;
      alpha = max(alpha, 0.96);
    }
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

const DUST_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uProgress;
  uniform float uSeed;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float n = noise(p * 3.4 + vec2(uSeed, uProgress * 2.2)) * 0.65
            + noise(p * 7.2 - vec2(uProgress * 1.8, uSeed * 2.1)) * 0.35;
    float puff = (1.0 - smoothstep(0.15, 0.98, r + (n - 0.5) * 0.38));
    float fade = smoothstep(0.0, 0.14, uProgress) * (1.0 - smoothstep(0.45, 1.0, uProgress));
    float alpha = puff * fade * 0.58;
    if (alpha < 0.015) discard;
    gl_FragColor = vec4(uColor * (0.85 + 0.25 * n), alpha);
  }
`;

function createCrackTextureBundle(THREE) {
  const size = 256;
  const cx = size / 2;
  const cy = size / 2;

  const height = new Float32Array(size * size);
  const albedoCvs = document.createElement('canvas');
  albedoCvs.width = size;
  albedoCvs.height = size;
  const actx = albedoCvs.getContext('2d');
  actx.clearRect(0, 0, size, size);

  const roughCvs = document.createElement('canvas');
  roughCvs.width = size;
  roughCvs.height = size;
  const rctx = roughCvs.getContext('2d');
  rctx.fillStyle = '#d8d8d8';
  rctx.fillRect(0, 0, size, size);

  const emitCvs = document.createElement('canvas');
  emitCvs.width = size;
  emitCvs.height = size;
  const ectx = emitCvs.getContext('2d');
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  const scorch = actx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.44);
  scorch.addColorStop(0.0, 'rgba(18, 16, 22, 0.78)');
  scorch.addColorStop(0.35, 'rgba(28, 24, 30, 0.46)');
  scorch.addColorStop(0.75, 'rgba(35, 30, 36, 0.14)');
  scorch.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  actx.fillStyle = scorch;
  actx.fillRect(0, 0, size, size);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const branches = 9;
  for (let b = 0; b < branches; b++) {
    let ang = (b / branches) * Math.PI * 2 + (rand() - 0.5) * 0.35;
    let x = cx + Math.cos(ang) * 6;
    let y = cy + Math.sin(ang) * 6;
    const steps = 6 + Math.floor(rand() * 4);
    const pts = [{ x, y }];
    for (let s = 0; s < steps; s++) {
      ang += (rand() - 0.5) * 0.42;
      const len = 10 + rand() * 12;
      x += Math.cos(ang) * len;
      y += Math.sin(ang) * len;
      pts.push({ x, y });

      if (s === 2 || s === 4) {
        const subAng = ang + (rand() > 0.5 ? 1 : -1) * (0.45 + rand() * 0.4);
        const sx = x + Math.cos(subAng) * (14 + rand() * 16);
        const sy = y + Math.sin(subAng) * (14 + rand() * 16);
        actx.strokeStyle = 'rgba(12, 10, 14, 0.85)';
        actx.lineWidth = 3.2;
        actx.beginPath();
        actx.moveTo(x, y);
        actx.lineTo(sx, sy);
        actx.stroke();

        ectx.strokeStyle = 'rgba(255, 210, 150, 0.65)';
        ectx.lineWidth = 1.6;
        ectx.beginPath();
        ectx.moveTo(x, y);
        ectx.lineTo(sx, sy);
        ectx.stroke();
      }
    }

    actx.lineCap = 'square';
    actx.strokeStyle = 'rgba(10, 8, 12, 0.92)';
    actx.lineWidth = 5.5;
    actx.beginPath();
    pts.forEach((pt, idx) => (idx === 0 ? actx.moveTo(pt.x, pt.y) : actx.lineTo(pt.x, pt.y)));
    actx.stroke();

    ectx.lineCap = 'square';
    ectx.strokeStyle = 'rgba(255, 232, 195, 0.92)';
    ectx.lineWidth = 2.6;
    ectx.beginPath();
    pts.forEach((pt, idx) => (idx === 0 ? ectx.moveTo(pt.x, pt.y) : ectx.lineTo(pt.x, pt.y)));
    ectx.stroke();

    rctx.strokeStyle = '#383838';
    rctx.lineWidth = 4.2;
    rctx.beginPath();
    pts.forEach((pt, idx) => (idx === 0 ? rctx.moveTo(pt.x, pt.y) : rctx.lineTo(pt.x, pt.y)));
    rctx.stroke();
  }

  const core = ectx.createRadialGradient(cx, cy, 2, cx, cy, 34);
  core.addColorStop(0.0, 'rgba(255, 245, 220, 0.95)');
  core.addColorStop(0.55, 'rgba(255, 190, 110, 0.35)');
  core.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ectx.fillStyle = core;
  ectx.fillRect(0, 0, size, size);

  const imgData = actx.getImageData(0, 0, size, size).data;
  for (let i = 0; i < size * size; i++) {
    const a = imgData[i * 4 + 3] / 255;
    const lum = (imgData[i * 4] + imgData[i * 4 + 1] + imgData[i * 4 + 2]) / (255 * 3);
    height[i] = 1.0 - a * (1.0 - lum * 0.5);
  }

  const normCvs = document.createElement('canvas');
  normCvs.width = size;
  normCvs.height = size;
  const nctx = normCvs.getContext('2d');
  const nImg = nctx.createImageData(size, size);
  const strength = 4.2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xl = height[y * size + Math.max(0, x - 1)];
      const xr = height[y * size + Math.min(size - 1, x + 1)];
      const yu = height[Math.max(0, y - 1) * size + x];
      const yd = height[Math.min(size - 1, y + 1) * size + x];
      let nx = (xl - xr) * strength;
      let ny = (yu - yd) * strength;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      const o = (y * size + x) * 4;
      nImg.data[o + 0] = Math.round((nx * 0.5 + 0.5) * 255);
      nImg.data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nImg.data[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nImg.data[o + 3] = 255;
    }
  }
  nctx.putImageData(nImg, 0, 0);

  const albedoMap = new THREE.CanvasTexture(albedoCvs);
  const normalMap = new THREE.CanvasTexture(normCvs);
  const roughnessMap = new THREE.CanvasTexture(roughCvs);
  const emissiveMap = new THREE.CanvasTexture(emitCvs);
  albedoMap.needsUpdate = true;
  normalMap.needsUpdate = true;
  roughnessMap.needsUpdate = true;
  emissiveMap.needsUpdate = true;
  return { albedoMap, normalMap, roughnessMap, emissiveMap };
}

function createContactAOTexture(THREE) {
  const size = 128;
  const cvs = document.createElement('canvas');
  cvs.width = size;
  cvs.height = size;
  const ctx = cvs.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size * 0.48);
  g.addColorStop(0.0, 'rgba(6, 9, 18, 0.72)');
  g.addColorStop(0.45, 'rgba(8, 12, 22, 0.42)');
  g.addColorStop(0.78, 'rgba(10, 14, 24, 0.14)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cvs);
  tex.needsUpdate = true;
  return tex;
}

// Crisp low-poly voxel 3D weapon view-models (mounted to runner's right hand + 1st-person anchor)
export function buildBrawlWeaponModel(THREE, weaponId) {
  const g = new THREE.Group();
  const mk = (w, h, d, col, x = 0, y = 0, z = 0, emissive = 0x000000, eInt = 0) => {
    const mat = new THREE.MeshStandardMaterial({
      color: col,
      emissive,
      emissiveIntensity: eInt,
      roughness: 0.45,
      metalness: 0.25,
      flatShading: true
    });
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  };

  let muzzleLocal = new THREE.Vector3(0, 0.1, 1.3);

  if (weaponId === 'rocket_launcher') {
    // Chunky olive/slate shoulder launcher with flared coral nozzle & warhead tip
    mk(0.42, 0.42, 1.48, 0x334155, 0, 0.14, 0.35);
    mk(0.50, 0.50, 0.24, 0xFF5D3D, 0, 0.14, 1.06, 0xEF4444, 0.45);
    mk(0.48, 0.48, 0.22, 0x1E293B, 0, 0.14, -0.34);
    mk(0.24, 0.24, 0.28, 0xFACC15, 0, 0.14, 1.24, 0xF97316, 0.65);
    mk(0.10, 0.24, 0.10, 0xF8FAFC, 0, 0.44, 0.72); // iron sight
    mk(0.18, 0.38, 0.20, 0x111827, 0, -0.18, 0.10); // grip
    muzzleLocal = new THREE.Vector3(0, 0.14, 1.42);
  } else if (weaponId === 'knockback_pistol') {
    // Blocky gold-and-slate kinetic pistol with cyan glowing barrel
    mk(0.22, 0.26, 0.86, 0x1E293B, 0, 0.12, 0.38);
    mk(0.25, 0.14, 0.72, 0xFACC15, 0, 0.24, 0.34, 0xCA8A04, 0.35);
    mk(0.16, 0.16, 0.24, 0x22D3EE, 0, 0.12, 0.88, 0x06B6D4, 0.75);
    mk(0.18, 0.36, 0.20, 0x111827, 0, -0.14, 0.08);
    muzzleLocal = new THREE.Vector3(0, 0.12, 1.04);
  } else if (weaponId === 'lasso_swap') {
    // Neon pink energy reel + glowing tether loop
    mk(0.26, 0.26, 0.62, 0x334155, 0, 0.12, 0.26);
    mk(0.38, 0.38, 0.18, 0xF472B6, 0, 0.12, 0.62, 0xEC4899, 0.65);
    const loop = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.06, 6, 12),
      new THREE.MeshBasicMaterial({ color: 0xF9A8D4 })
    );
    loop.position.set(0, 0.12, 0.90);
    g.add(loop);
    mk(0.16, 0.32, 0.18, 0x111827, 0, -0.14, 0.06);
    muzzleLocal = new THREE.Vector3(0, 0.12, 1.15);
  } else if (weaponId === 'tile_breaker') {
    // Heavy purple/obsidian seismic jackhammer
    mk(0.18, 0.18, 0.92, 0x334155, 0, 0.12, 0.32);
    mk(0.56, 0.44, 0.46, 0x1E1B4B, 0, 0.12, 0.78);
    mk(0.38, 0.28, 0.50, 0xA855F7, 0, 0.12, 0.80, 0x9333EA, 0.75);
    mk(0.18, 0.32, 0.18, 0x111827, 0, -0.14, 0.08);
    muzzleLocal = new THREE.Vector3(0, 0.12, 1.12);
  } else if (weaponId === 'bumper_drone') {
    // Compact hovering cyan voxel quad-drone held at the ready
    mk(0.46, 0.18, 0.46, 0x0F172A, 0, 0.18, 0.42);
    mk(0.26, 0.22, 0.26, 0x22D3EE, 0, 0.24, 0.42, 0x06B6D4, 0.7);
    [[-0.28, -0.28], [0.28, -0.28], [-0.28, 0.28], [0.28, 0.28]].forEach(([rx, rz]) => {
      mk(0.18, 0.08, 0.18, 0x38BDF8, rx, 0.26, 0.42 + rz, 0x0284C7, 0.5);
    });
    muzzleLocal = new THREE.Vector3(0, 0.2, 0.9);
  } else if (weaponId === 'gravity_well') {
    // Dark metal prongs cradling a violet vortex orb
    mk(0.24, 0.24, 0.56, 0x1E293B, 0, 0.12, 0.24);
    mk(0.10, 0.10, 0.44, 0x6366F1, -0.20, 0.20, 0.62);
    mk(0.10, 0.10, 0.44, 0x6366F1, 0.20, 0.20, 0.62);
    mk(0.32, 0.32, 0.32, 0x818CF8, 0, 0.16, 0.72, 0x6366F1, 0.9);
    muzzleLocal = new THREE.Vector3(0, 0.16, 0.96);
  } else if (weaponId === 'pinball_pad') {
    // Spring-loaded emerald bumper disc
    mk(0.62, 0.16, 0.62, 0x1E293B, 0, 0.12, 0.42);
    mk(0.48, 0.20, 0.48, 0x4ADE80, 0, 0.22, 0.42, 0x16A34A, 0.65);
    mk(0.24, 0.14, 0.24, 0xFACC15, 0, 0.30, 0.42, 0xCA8A04, 0.55);
    muzzleLocal = new THREE.Vector3(0, 0.22, 0.85);
  } else {
    // frost_skates: crystalline cryo gauntlet/blades
    mk(0.34, 0.28, 0.68, 0x0EA5E9, 0, 0.14, 0.36, 0x38BDF8, 0.6);
    mk(0.14, 0.18, 0.56, 0xE0F2FE, -0.14, 0.12, 0.76, 0x7DD3FC, 0.75);
    mk(0.14, 0.18, 0.56, 0xE0F2FE, 0.14, 0.12, 0.76, 0x7DD3FC, 0.75);
    muzzleLocal = new THREE.Vector3(0, 0.14, 1.05);
  }

  g.userData.muzzleLocal = muzzleLocal;
  return g;
}

export function buildBrawlProjectileModel(THREE, kind, colorHex) {
  const g = new THREE.Group();
  if (kind === 'rocket_launcher') {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.32, 0.86),
      new THREE.MeshStandardMaterial({ color: 0xFF5D3D, emissive: 0xEF4444, emissiveIntensity: 0.7, flatShading: true })
    );
    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.44, 6),
      new THREE.MeshStandardMaterial({ color: 0xFACC15, emissive: 0xF97316, emissiveIntensity: 0.8, flatShading: true })
    );
    nose.rotation.x = Math.PI / 2;
    nose.position.z = 0.62;
    const flame = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.22, 0.48),
      new THREE.MeshBasicMaterial({ color: 0xFEF08A })
    );
    flame.position.z = -0.60;
    g.add(body, nose, flame);
  } else if (kind === 'lasso_swap') {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.34, 0.08, 6, 12),
      new THREE.MeshBasicMaterial({ color: 0xF472B6 })
    );
    ring.rotation.x = Math.PI / 2;
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      new THREE.MeshBasicMaterial({ color: 0xFDE047 })
    );
    g.add(ring, core);
  } else {
    // knockback_pistol kinetic tracer bolt
    const bolt = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.18, 0.62),
      new THREE.MeshBasicMaterial({ color: colorHex || 0xFACC15 })
    );
    const core = new THREE.Mesh(
      new THREE.BoxGeometry(0.10, 0.10, 0.72),
      new THREE.MeshBasicMaterial({ color: 0xFFFBEB })
    );
    g.add(bolt, core);
  }
  return g;
}

// 3D Articulated Grapple Tether + Voxel Anchor Hook/Claw
export function createGrappleVisuals(THREE, parent) {
  const root = new THREE.Group();
  root.visible = false;
  parent.add(root);

  const ropeMat = new THREE.MeshBasicMaterial({ color: 0x22D3EE });
  const rope = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.0), ropeMat);
  root.add(rope);

  const beads = [];
  const beadGeo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
  for (let i = 0; i < 6; i++) {
    const b = new THREE.Mesh(
      beadGeo,
      new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xFEF08A : 0x38BDF8 })
    );
    root.add(b);
    beads.push(b);
  }

  // Chunky 3D voxel anchor claw at the target endpoint
  const hook = new THREE.Group();
  const hMat = new THREE.MeshStandardMaterial({
    color: 0x22D3EE,
    emissive: 0x06B6D4,
    emissiveIntensity: 0.75,
    flatShading: true
  });
  const stem = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.56), hMat);
  const prongL = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.14, 0.18), new THREE.MeshBasicMaterial({ color: 0xFEF08A }));
  prongL.position.set(-0.28, 0, -0.18);
  prongL.rotation.y = 0.55;
  const prongR = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.14, 0.18), new THREE.MeshBasicMaterial({ color: 0xFEF08A }));
  prongR.position.set(0.28, 0, -0.18);
  prongR.rotation.y = -0.55;
  const prongU = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.54, 0.18), new THREE.MeshBasicMaterial({ color: 0xFEF08A }));
  prongU.position.set(0, 0.24, -0.18);
  prongU.rotation.x = -0.55;
  hook.add(stem, prongL, prongR, prongU);
  root.add(hook);

  const tmpMid = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();

  return {
    update(startVec, endVec, timeSec, tension = 0.5) {
      root.visible = true;
      tmpDir.subVectors(endVec, startVec);
      const len = Math.max(0.2, tmpDir.length());
      tmpMid.addVectors(startVec, endVec).multiplyScalar(0.5);

      rope.position.copy(tmpMid);
      rope.scale.set(0.9 + tension * 0.65, 0.9 + tension * 0.65, len);
      rope.lookAt(endVec);
      ropeMat.color.setHex(tension > 0.7 ? 0xFEF08A : 0x22D3EE);

      for (let i = 0; i < beads.length; i++) {
        const u = ((i / beads.length) + timeSec * (1.8 + tension * 3.2)) % 1.0;
        beads[i].position.lerpVectors(startVec, endVec, u);
        beads[i].rotation.set(timeSec * 6 + i, timeSec * 5, 0);
        const sc = 0.75 + Math.sin(timeSec * 12 + i) * 0.22;
        beads[i].scale.setScalar(sc);
      }

      hook.position.copy(endVec);
      hook.lookAt(startVec);
      hook.rotation.z = timeSec * (tension > 0.7 ? 12 : 4);
    },
    hide() {
      root.visible = false;
    }
  };
}

// Per-skill physical voxel attachments (zero foggy spheres!)
export function createAnchorWeightsVisual(THREE, parent) {
  const g = new THREE.Group();
  g.visible = false;
  const iron = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.6, flatShading: true });
  const glow = new THREE.MeshStandardMaterial({ color: 0xF97316, emissive: 0xEA580C, emissiveIntensity: 0.75, flatShading: true });
  [-0.58, 0.58].forEach((sx) => {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.42), iron);
    w.position.set(sx, 0.22, 0);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.10, 0.46), glow);
    band.position.set(sx, 0.24, 0);
    g.add(w, band);
  });
  parent.add(g);
  return g;
}

export function createMeteorBoardVisual(THREE, parent) {
  const g = new THREE.Group();
  g.visible = false;
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.86, 0.12, 1.85),
    new THREE.MeshStandardMaterial({ color: 0xF97316, emissive: 0xEA580C, emissiveIntensity: 0.65, flatShading: true })
  );
  board.position.set(0, 0.08, 0);
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.14, 1.72),
    new THREE.MeshBasicMaterial({ color: 0xFEF08A })
  );
  stripe.position.set(0, 0.09, 0);
  const nose = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.12, 0.36),
    new THREE.MeshBasicMaterial({ color: 0xFACC15 })
  );
  nose.position.set(0, 0.11, 1.02);
  g.add(board, stripe, nose);
  parent.add(g);
  return g;
}

export function createReflectorPlatesVisual(THREE, parent) {
  const g = new THREE.Group();
  g.visible = false;
  const plates = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.56, 0.12),
      new THREE.MeshStandardMaterial({ color: 0xA78BFA, emissive: 0x7C3AED, emissiveIntensity: 0.65, flatShading: true })
    );
    const core = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.32, 0.16),
      new THREE.MeshBasicMaterial({ color: 0xFDE047 })
    );
    p.add(frame, core);
    g.add(p);
    plates.push(p);
  }
  parent.add(g);
  return {
    grp: g,
    update(timeSec, stacks, visible) {
      g.visible = Boolean(visible);
      if (!visible) return;
      const spd = 3.2 + stacks * 1.4;
      for (let i = 0; i < plates.length; i++) {
        const a = timeSec * spd + (i * Math.PI * 2) / 3;
        plates[i].position.set(Math.cos(a) * 1.02, 0.68 + Math.sin(timeSec * 5 + i) * 0.08, Math.sin(a) * 1.02);
        plates[i].rotation.y = -a + Math.PI / 2;
      }
    }
  };
}

export function createStylizedVfx(THREE, scene) {
  const vfxGroup = new THREE.Group();
  scene.add(vfxGroup);

  let currentTheme = 'slate';
  function setTheme(themeKey) {
    currentTheme = THEME_VFX_PALETTES[themeKey] ? themeKey : 'slate';
  }
  function getThemePalette() {
    return THEME_VFX_PALETTES[currentTheme] || THEME_VFX_PALETTES.slate;
  }

  const crackBundle = createCrackTextureBundle(THREE);
  const aoTex = createContactAOTexture(THREE);
  const quadGeo = new THREE.PlaneGeometry(1, 1);
  const coneGeo = new THREE.CylinderGeometry(1.15, 0.36, 1.0, 14, 1, true);

  // --- Instanced Voxel Debris Pool ---
  const debrisGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  const debrisMat = new THREE.MeshStandardMaterial({
    color: 0xFFFFFF,
    roughness: 0.62,
    metalness: 0.08,
    flatShading: true,
    vertexColors: false
  });
  const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
  debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debrisMesh.castShadow = true;
  debrisMesh.receiveShadow = false;
  debrisMesh.frustumCulled = false;
  const debrisData = [];
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  dummy.scale.set(0, 0, 0);
  dummy.updateMatrix();
  for (let i = 0; i < MAX_DEBRIS; i++) {
    debrisMesh.setMatrixAt(i, dummy.matrix);
    debrisMesh.setColorAt(i, tmpColor.setHex(0xFFFFFF));
    debrisData.push({
      alive: false, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, vrz: 0,
      life: 0, maxLife: 0.7, baseScale: 1
    });
  }
  debrisMesh.instanceMatrix.needsUpdate = true;
  if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
  vfxGroup.add(debrisMesh);

  // --- Instanced Additive Spark Pool ---
  const sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.28);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xFFFFFF,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sparkMesh.frustumCulled = false;
  const sparkData = [];
  for (let i = 0; i < MAX_SPARKS; i++) {
    sparkMesh.setMatrixAt(i, dummy.matrix);
    sparkMesh.setColorAt(i, tmpColor.setHex(0xFFFFFF));
    sparkData.push({
      alive: false, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0,
      life: 0, maxLife: 0.4, baseScale: 1
    });
  }
  sparkMesh.instanceMatrix.needsUpdate = true;
  if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
  vfxGroup.add(sparkMesh);

  let debrisCursor = 0;
  let sparkCursor = 0;

  const activeWaves = [];
  const activePlumes = [];
  const activeCracks = [];

  // --- Ground Contact AO Blob ---
  const contactAO = new THREE.Mesh(
    quadGeo,
    new THREE.MeshBasicMaterial({
      map: aoTex,
      transparent: true,
      opacity: 0.75,
      depthWrite: false
    })
  );
  contactAO.rotation.x = -Math.PI / 2;
  contactAO.position.set(0, 0.078, 0);
  contactAO.renderOrder = 3;
  contactAO.visible = false;
  vfxGroup.add(contactAO);

  // --- Leap Landing Target Reticle ---
  const leapReticleMat = new THREE.ShaderMaterial({
    vertexShader: SHOCKWAVE_VERT,
    fragmentShader: RETICLE_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(0xEF4444) },
      uTime: { value: 0 },
      uPulse: { value: 0.5 }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const leapReticle = new THREE.Mesh(quadGeo, leapReticleMat);
  leapReticle.rotation.x = -Math.PI / 2;
  leapReticle.position.set(0, 0.092, 0);
  leapReticle.renderOrder = 4;
  leapReticle.visible = false;
  vfxGroup.add(leapReticle);

  // --- Creative Diegetic Octagonal Prime Gauge + 3 Orbiting Voxel Chevrons (NO generic bubble!) ---
  const primeGaugeMat = new THREE.ShaderMaterial({
    vertexShader: SHOCKWAVE_VERT,
    fragmentShader: PRIME_GAUGE_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(0xEF4444) },
      uAccent: { value: new THREE.Color(0xFACC15) },
      uTime: { value: 0 },
      uProgress: { value: 1.0 }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const primeGauge = new THREE.Mesh(quadGeo, primeGaugeMat);
  primeGauge.rotation.x = -Math.PI / 2;
  primeGauge.scale.set(2.55, 2.55, 1);
  primeGauge.renderOrder = 4;
  primeGauge.visible = false;
  vfxGroup.add(primeGauge);

  const primeOrbitGroup = new THREE.Group();
  primeOrbitGroup.visible = false;
  const primeChevrons = [];
  const chevGeo = new THREE.BoxGeometry(0.22, 0.14, 0.22);
  for (let i = 0; i < 3; i++) {
    const cm = new THREE.Mesh(chevGeo, new THREE.MeshBasicMaterial({ color: 0xFACC15 }));
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.22, 0.12),
      new THREE.MeshBasicMaterial({ color: 0x111827 })
    );
    cap.position.y = 0.04;
    const holder = new THREE.Group();
    holder.add(cm, cap);
    primeOrbitGroup.add(holder);
    primeChevrons.push({ holder, mat: cm.material });
  }
  vfxGroup.add(primeOrbitGroup);

  function spawnDebris(x, y, z, colorHex, count = 10, upward = 4.6, spread = 4.8, opts = {}) {
    const pal = getThemePalette();
    const useTheme = opts?.themed !== false;
    for (let i = 0; i < count; i++) {
      const idx = debrisCursor;
      debrisCursor = (debrisCursor + 1) % MAX_DEBRIS;
      const d = debrisData[idx];
      const a = Math.random() * Math.PI * 2;
      const sp = (0.35 + Math.random() * 0.85) * spread;
      d.alive = true;
      d.x = x + (Math.random() - 0.5) * 0.35;
      d.y = y + Math.random() * 0.25;
      d.z = z + (Math.random() - 0.5) * 0.35;
      d.vx = Math.cos(a) * sp;
      d.vy = upward * (0.55 + Math.random() * 0.75);
      d.vz = Math.sin(a) * sp;
      d.rx = Math.random() * Math.PI;
      d.ry = Math.random() * Math.PI;
      d.rz = Math.random() * Math.PI;
      d.vrx = (Math.random() - 0.5) * 16;
      d.vry = (Math.random() - 0.5) * 16;
      d.vrz = (Math.random() - 0.5) * 16;
      d.maxLife = 0.42 + Math.random() * 0.42;
      d.life = d.maxLife;
      d.baseScale = 0.65 + Math.random() * 0.95;

      tmpColor.setHex(colorHex);
      if (useTheme) {
        tmpColor.lerp(new THREE.Color(pal.debris), 0.65);
      }
      if (i % 3 === 0) tmpColor.offsetHSL(0, 0, 0.12);
      else if (i % 4 === 0) tmpColor.multiplyScalar(0.68);
      debrisMesh.setColorAt(idx, tmpColor);
    }
    if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
  }

  function spawnSparks(x, y, z, colorHex, count = 10, upward = 5.5, spread = 8.2, opts = {}) {
    const pal = getThemePalette();
    const useTheme = opts?.themed !== false;
    for (let i = 0; i < count; i++) {
      const idx = sparkCursor;
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
      const s = sparkData[idx];
      const a = Math.random() * Math.PI * 2;
      const sp = (0.45 + Math.random() * 0.75) * spread;
      s.alive = true;
      s.x = x;
      s.y = y + Math.random() * 0.2;
      s.z = z;
      s.vx = Math.cos(a) * sp;
      s.vy = upward * (0.45 + Math.random() * 0.95);
      s.vz = Math.sin(a) * sp;
      s.maxLife = 0.18 + Math.random() * 0.24;
      s.life = s.maxLife;
      s.baseScale = 0.75 + Math.random() * 0.85;

      tmpColor.setHex(colorHex);
      if (useTheme) {
        tmpColor.lerp(new THREE.Color(pal.spark), 0.5);
      }
      tmpColor.lerp(new THREE.Color(0xFFFBEB), 0.35);
      sparkMesh.setColorAt(idx, tmpColor);
    }
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
  }

  function spawnMuzzleFlash(x, y, z, dirX, dirZ, colorHex = 0xFACC15) {
    for (let i = 0; i < 8; i++) {
      const idx = sparkCursor;
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
      const s = sparkData[idx];
      const spreadA = (Math.random() - 0.5) * 0.7;
      const baseA = Math.atan2(dirX, dirZ) + spreadA;
      const sp = 7 + Math.random() * 9;
      s.alive = true;
      s.x = x;
      s.y = y;
      s.z = z;
      s.vx = Math.sin(baseA) * sp;
      s.vy = (Math.random() - 0.3) * 3.5;
      s.vz = Math.cos(baseA) * sp;
      s.maxLife = 0.12 + Math.random() * 0.08;
      s.life = s.maxLife;
      s.baseScale = 1.05 + Math.random() * 0.5;
      tmpColor.setHex(i % 2 === 0 ? 0xFFFBEB : colorHex);
      sparkMesh.setColorAt(idx, tmpColor);
    }
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
    spawnDustPlume(x, z, 0.85, colorHex, false);
  }

  function spawnShockwave(x, z, colorHex, maxScale = 3.2, opts = {}) {
    const pal = getThemePalette();
    const useTheme = opts?.themed !== false;
    const baseCol = new THREE.Color(colorHex);
    if (useTheme) baseCol.lerp(new THREE.Color(pal.shockwave), 0.45);
    const heavy = Boolean(opts.heavy);
    const count = heavy ? 2 : 1;
    for (let k = 0; k < count; k++) {
      while (activeWaves.length >= MAX_SHOCKWAVES) {
        const old = activeWaves.shift();
        vfxGroup.remove(old.mesh);
        old.mat.dispose();
      }
      const hotCol = baseCol.clone().lerp(new THREE.Color(0xFFFBEB), 0.65);
      const mat = new THREE.ShaderMaterial({
        vertexShader: SHOCKWAVE_VERT,
        fragmentShader: SHOCKWAVE_FRAG,
        uniforms: {
          uColor: { value: baseCol.clone() },
          uHotColor: { value: hotCol },
          uProgress: { value: 0 },
          uAlpha: { value: heavy && k === 1 ? 0.78 : 0.96 },
          uSeed: { value: Math.random() * 50.0 }
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(quadGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, 0.096 + k * 0.025, z);
      mesh.renderOrder = 5;
      const targetDia = Math.max(2.2, maxScale * (k === 1 ? 1.45 : 2.05));
      mesh.scale.set(targetDia, targetDia, 1);
      vfxGroup.add(mesh);
      activeWaves.push({
        mesh,
        mat,
        age: k === 1 ? -0.075 : 0,
        dur: heavy ? (k === 1 ? 0.44 : 0.56) : 0.36
      });
    }
  }

  function spawnGroundCrack(x, z, radius = 3.6, colorHex = null, opts = {}) {
    while (activeCracks.length >= MAX_CRACKS) {
      const old = activeCracks.shift();
      vfxGroup.remove(old.mesh);
      old.mat.dispose();
    }
    const pal = getThemePalette();
    const baseTint = new THREE.Color(0xFFFFFF).lerp(new THREE.Color(pal.crackTint), 0.35);
    const fissureCol = new THREE.Color(pal.fissureGlow);
    if (colorHex !== null && colorHex !== undefined) {
      fissureCol.lerp(new THREE.Color(colorHex), 0.30);
    }

    let cx = x;
    let cz = z;
    let dia = Math.max(2.8, radius * 1.9);
    const clampR = typeof opts?.clampRadius === 'number' && Number.isFinite(opts.clampRadius) ? opts.clampRadius : null;
    if (clampR !== null && clampR > 0.6) {
      const maxDia = Math.max(1.8, clampR * 1.55);
      if (dia > maxDia) dia = maxDia;
      const dist = Math.hypot(cx, cz);
      const maxDist = Math.max(0, clampR - dia * 0.36);
      if (dist > maxDist && dist > 0.001) {
        const s = maxDist / dist;
        cx *= s;
        cz *= s;
      }
    }

    const mat = new THREE.MeshStandardMaterial({
      color: baseTint,
      map: crackBundle.albedoMap,
      normalMap: crackBundle.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: crackBundle.roughnessMap,
      roughness: 0.9,
      metalness: 0.05,
      emissive: fissureCol,
      emissiveMap: crackBundle.emissiveMap,
      emissiveIntensity: 1.55,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4
    });
    const mesh = new THREE.Mesh(quadGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(cx, 0.088 + (activeCracks.length % 4) * 0.002, cz);
    mesh.scale.set(dia, dia, 1);
    mesh.renderOrder = 4;
    mesh.receiveShadow = true;
    vfxGroup.add(mesh);
    activeCracks.push({ mesh, mat, age: 0, dur: 4.8 });
  }

  function spawnDustPlume(x, z, radius = 2.6, colorHex = 0xE2E8F0, withCone = true, opts = {}) {
    const pal = getThemePalette();
    const useTheme = opts?.themed !== false;
    const dustColor = new THREE.Color(colorHex);
    if (useTheme) {
      dustColor.lerp(new THREE.Color(pal.dust), 0.60);
    }
    dustColor.lerp(new THREE.Color(0xF8FAFC), 0.28);

    const puffs = withCone ? 6 : 4;
    for (let i = 0; i < puffs; i++) {
      while (activePlumes.length >= MAX_PLUMES) {
        const old = activePlumes.shift();
        vfxGroup.remove(old.mesh);
        old.mat.dispose();
      }
      const a = (i / puffs) * Math.PI * 2 + Math.random() * 0.5;
      const dist = radius * (0.28 + Math.random() * 0.34);
      const mat = new THREE.ShaderMaterial({
        vertexShader: SHOCKWAVE_VERT,
        fragmentShader: DUST_FRAG,
        uniforms: {
          uColor: { value: dustColor.clone() },
          uProgress: { value: 0 },
          uSeed: { value: Math.random() * 40.0 }
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(quadGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x + Math.cos(a) * dist, 0.16 + Math.random() * 0.2, z + Math.sin(a) * dist);
      mesh.renderOrder = 4;
      const baseDia = 1.4 + radius * 0.45;
      vfxGroup.add(mesh);
      activePlumes.push({
        mesh,
        mat,
        age: 0,
        dur: 0.48 + Math.random() * 0.24,
        baseDia,
        vx: Math.cos(a) * (1.8 + Math.random() * 1.4),
        vz: Math.sin(a) * (1.8 + Math.random() * 1.4),
        vy: 1.5 + Math.random() * 1.2,
        isCone: false
      });
    }

    if (withCone) {
      while (activePlumes.length >= MAX_PLUMES) {
        const old = activePlumes.shift();
        vfxGroup.remove(old.mesh);
        old.mat.dispose();
      }
      const coneCol = useTheme
        ? new THREE.Color(colorHex).lerp(new THREE.Color(pal.shockwave), 0.45)
        : new THREE.Color(colorHex);
      const coneMat = new THREE.MeshBasicMaterial({
        color: coneCol,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(x, 0.55, z);
      cone.scale.set(radius * 0.45, 0.85, radius * 0.45);
      cone.renderOrder = 5;
      vfxGroup.add(cone);
      activePlumes.push({
        mesh: cone,
        mat: coneMat,
        age: 0,
        dur: 0.26,
        baseDia: radius * 0.95,
        vx: 0, vz: 0, vy: 2.8,
        isCone: true
      });
    }
  }

  function createFresnelHalo(radius, colorHex) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: SHOCKWAVE_VERT,
      fragmentShader: RETICLE_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uTime: { value: 0 },
        uPulse: { value: 0.6 }
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(quadGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.set(radius * 2.1, radius * 2.1, 1);
    return mesh;
  }

  function createEnergyFieldMesh(kind, radius, colorHex) {
    if (kind === 'tile_pit') {
      const pal = getThemePalette();
      const grp = new THREE.Group();
      grp.userData.isPit = true;
      const holeR = radius * 0.94;

      // 1) Stencil mask disc cuts cleanly through ringObjs (renderOrder = 2)
      const maskGeo = new THREE.CircleGeometry(holeR, 16);
      maskGeo.rotateX(-Math.PI / 2);
      const maskMat = new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: false,
        depthTest: true,
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.AlwaysStencilFunc,
        stencilFail: THREE.KeepStencilOp,
        stencilZFail: THREE.KeepStencilOp,
        stencilZPass: THREE.ReplaceStencilOp
      });
      const maskMesh = new THREE.Mesh(maskGeo, maskMat);
      maskMesh.position.y = 0.084;
      maskMesh.renderOrder = 1;
      grp.add(maskMesh);

      // 2) Recessed 3D vertical inner shaft walls (clipped inside stencil === 1)
      const upperGeo = new THREE.CylinderGeometry(holeR, holeR, 1.05, 16, 1, true);
      const upperMat = new THREE.MeshStandardMaterial({
        color: pal.pitWall,
        roughness: 0.92,
        flatShading: true,
        side: THREE.BackSide,
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.EqualStencilFunc,
        stencilFail: THREE.KeepStencilOp,
        stencilZFail: THREE.KeepStencilOp,
        stencilZPass: THREE.KeepStencilOp
      });
      const upperWall = new THREE.Mesh(upperGeo, upperMat);
      upperWall.position.y = -0.445;
      upperWall.renderOrder = 3;
      grp.add(upperWall);

      const lowerGeo = new THREE.CylinderGeometry(holeR, radius * 0.84, 2.4, 16, 1, true);
      const lowerMat = new THREE.MeshBasicMaterial({
        color: 0x090712,
        side: THREE.BackSide,
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.EqualStencilFunc,
        stencilFail: THREE.KeepStencilOp,
        stencilZFail: THREE.KeepStencilOp,
        stencilZPass: THREE.KeepStencilOp
      });
      const lowerWall = new THREE.Mesh(lowerGeo, lowerMat);
      lowerWall.position.y = -2.15;
      lowerWall.renderOrder = 3;
      grp.add(lowerWall);

      const bottomGeo = new THREE.CircleGeometry(radius * 0.88, 16);
      bottomGeo.rotateX(-Math.PI / 2);
      const bottomMat = new THREE.MeshBasicMaterial({
        color: 0x040308,
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.EqualStencilFunc,
        stencilFail: THREE.KeepStencilOp,
        stencilZFail: THREE.KeepStencilOp,
        stencilZPass: THREE.KeepStencilOp
      });
      const bottomCap = new THREE.Mesh(bottomGeo, bottomMat);
      bottomCap.position.y = -3.32;
      bottomCap.renderOrder = 3;
      grp.add(bottomCap);

      // 3) 3D beveled cracked rim collar + glowing fissure skirt around the opening
      const rimGeo = new THREE.TorusGeometry(radius * 0.96, 0.14, 6, 16);
      const rimMat = new THREE.MeshStandardMaterial({
        color: pal.pitRim,
        roughness: 0.78,
        flatShading: true
      });
      const rimMesh = new THREE.Mesh(rimGeo, rimMat);
      rimMesh.rotation.x = Math.PI / 2;
      rimMesh.scale.set(1, 1, 0.45);
      rimMesh.position.y = 0.088;
      rimMesh.renderOrder = 4;
      grp.add(rimMesh);

      const skirtGeo = new THREE.RingGeometry(holeR, radius * 1.32, 16);
      skirtGeo.rotateX(-Math.PI / 2);
      const skirtMat = new THREE.MeshBasicMaterial({
        color: pal.fissureGlow,
        transparent: true,
        opacity: 0.55,
        depthWrite: false
      });
      const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
      skirtMesh.position.y = 0.090;
      skirtMesh.renderOrder = 4;
      grp.add(skirtMesh);

      return grp;
    }
    const mat = new THREE.ShaderMaterial({
      vertexShader: SHOCKWAVE_VERT,
      fragmentShader: RETICLE_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uTime: { value: 0 },
        uPulse: { value: kind === 'gravity_well' ? 0.9 : 0.55 }
      },
      transparent: true,
      depthWrite: false,
      blending: kind === 'ice_patch' ? THREE.NormalBlending : THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(quadGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.set(radius * 2.0, radius * 2.0, 1);
    mesh.position.y = 0.086;
    mesh.renderOrder = 4;
    return mesh;
  }

  function updateContactAO(x, y, z, visible) {
    contactAO.visible = Boolean(visible);
    if (!visible) return;
    const h = Math.max(0, y);
    const sc = Math.max(0.75, 1.35 - h * 0.07);
    contactAO.position.set(x, 0.078, z);
    contactAO.scale.set(sc, sc, 1);
    contactAO.material.opacity = Math.max(0.20, 0.72 - h * 0.075);
  }

  function updateLeapReticle(x, z, radius, visible, timeSec, pulse = 0.65, colorHex = 0xEF4444) {
    leapReticle.visible = Boolean(visible);
    if (!visible) return;
    leapReticle.position.set(x, 0.092, z);
    leapReticle.scale.set(radius * 2.0, radius * 2.0, 1);
    leapReticleMat.uniforms.uTime.value = timeSec;
    leapReticleMat.uniforms.uPulse.value = pulse;
    leapReticleMat.uniforms.uColor.value.setHex(colorHex);
  }

  // Diegetic Octagonal Prime Gauge + 3 Orbiting Voxel Chevrons (zero body/face occlusion!)
  function updateSkillAura(x, y, z, visible, timeSec, colorHex = 0xEF4444, progress = 1.0) {
    const show = Boolean(visible);
    primeGauge.visible = show;
    primeOrbitGroup.visible = show;
    if (!show) return;

    const p = Math.max(0, Math.min(1, progress));
    primeGauge.position.set(x, 0.094, z);
    primeGauge.rotation.z = timeSec * 0.45;
    primeGaugeMat.uniforms.uTime.value = timeSec;
    primeGaugeMat.uniforms.uProgress.value = p;
    primeGaugeMat.uniforms.uColor.value.setHex(colorHex);

    const gy = Math.max(0, y) + 0.28;
    primeOrbitGroup.position.set(x, gy, z);
    const sc = 0.65 + p * 0.45;
    for (let i = 0; i < primeChevrons.length; i++) {
      const a = timeSec * 4.2 + (i * Math.PI * 2) / 3;
      const ch = primeChevrons[i];
      ch.holder.position.set(Math.cos(a) * 1.06, Math.sin(timeSec * 8 + i * 2) * 0.07, Math.sin(a) * 1.06);
      ch.holder.rotation.y = -a + Math.PI / 2;
      ch.holder.scale.setScalar(sc);
      ch.mat.color.setHex(i === 0 ? 0xFACC15 : colorHex);
    }
  }

  function update(dt, timeSec) {
    let debrisDirty = false;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const d = debrisData[i];
      if (!d.alive) continue;
      debrisDirty = true;
      d.life -= dt;
      if (d.life <= 0) {
        d.alive = false;
        dummy.position.set(0, -50, 0);
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        debrisMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      d.vy -= 19.5 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y < 0.09) {
        d.y = 0.09;
        d.vy = Math.abs(d.vy) * 0.42;
        d.vx *= 0.74;
        d.vz *= 0.74;
      }
      d.rx += d.vrx * dt;
      d.ry += d.vry * dt;
      d.rz += d.vrz * dt;
      const s = d.baseScale * Math.min(1, (d.life / d.maxLife) * 1.6);
      dummy.position.set(d.x, d.y, d.z);
      dummy.rotation.set(d.rx, d.ry, d.rz);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      debrisMesh.setMatrixAt(i, dummy.matrix);
    }
    if (debrisDirty) debrisMesh.instanceMatrix.needsUpdate = true;

    let sparksDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = sparkData[i];
      if (!s.alive) continue;
      sparksDirty = true;
      s.life -= dt;
      if (s.life <= 0) {
        s.alive = false;
        dummy.position.set(0, -50, 0);
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        sparkMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      s.vy -= 12.0 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const sc = s.baseScale * (s.life / s.maxLife);
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, Math.atan2(s.vx, s.vz), 0);
      dummy.scale.set(sc, sc, sc * 2.1);
      dummy.updateMatrix();
      sparkMesh.setMatrixAt(i, dummy.matrix);
    }
    if (sparksDirty) sparkMesh.instanceMatrix.needsUpdate = true;

    for (let i = activeWaves.length - 1; i >= 0; i--) {
      const w = activeWaves[i];
      w.age += dt;
      if (w.age < 0) {
        w.mesh.visible = false;
        continue;
      }
      w.mesh.visible = true;
      const p = w.age / w.dur;
      if (p >= 1) {
        vfxGroup.remove(w.mesh);
        w.mat.dispose();
        activeWaves.splice(i, 1);
      } else {
        w.mat.uniforms.uProgress.value = p;
      }
    }

    for (let i = activePlumes.length - 1; i >= 0; i--) {
      const pl = activePlumes[i];
      pl.age += dt;
      const p = pl.age / pl.dur;
      if (p >= 1) {
        vfxGroup.remove(pl.mesh);
        pl.mat.dispose();
        activePlumes.splice(i, 1);
        continue;
      }
      if (pl.isCone) {
        const sc = pl.baseDia * (0.45 + p * 0.95);
        pl.mesh.scale.set(sc, 0.75 + p * 1.45, sc);
        pl.mesh.position.y += pl.vy * dt * (1 - p);
        pl.mat.opacity = 0.42 * (1 - p);
      } else {
        pl.mesh.position.x += pl.vx * dt * (1 - p * 0.55);
        pl.mesh.position.z += pl.vz * dt * (1 - p * 0.55);
        pl.mesh.position.y += pl.vy * dt * (1 - p * 0.4);
        const sc = pl.baseDia * (0.65 + p * 0.85);
        pl.mesh.scale.set(sc, sc, 1);
        pl.mat.uniforms.uProgress.value = p;
      }
    }

    for (let i = activeCracks.length - 1; i >= 0; i--) {
      const c = activeCracks[i];
      c.age += dt;
      if (c.age >= c.dur) {
        vfxGroup.remove(c.mesh);
        c.mat.dispose();
        activeCracks.splice(i, 1);
        continue;
      }
      const p = c.age / c.dur;
      c.mat.emissiveIntensity = Math.max(0, 1.5 * (1 - Math.min(1, p * 2.4)));
      if (p > 0.65) {
        c.mat.opacity = Math.max(0, 0.96 * (1 - (p - 0.65) / 0.35));
      }
    }

    if (leapReticle.visible) leapReticleMat.uniforms.uTime.value = timeSec;
    if (primeGauge.visible) primeGaugeMat.uniforms.uTime.value = timeSec;
  }

  function clear() {
    for (let i = 0; i < MAX_DEBRIS; i++) {
      debrisData[i].alive = false;
      dummy.position.set(0, -50, 0);
      dummy.scale.set(0, 0, 0);
      dummy.updateMatrix();
      debrisMesh.setMatrixAt(i, dummy.matrix);
    }
    debrisMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_SPARKS; i++) {
      sparkData[i].alive = false;
      dummy.position.set(0, -50, 0);
      dummy.scale.set(0, 0, 0);
      dummy.updateMatrix();
      sparkMesh.setMatrixAt(i, dummy.matrix);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;

    while (activeWaves.length) {
      const w = activeWaves.pop();
      vfxGroup.remove(w.mesh);
      w.mat.dispose();
    }
    while (activePlumes.length) {
      const pl = activePlumes.pop();
      vfxGroup.remove(pl.mesh);
      pl.mat.dispose();
    }
    while (activeCracks.length) {
      const c = activeCracks.pop();
      vfxGroup.remove(c.mesh);
      c.mat.dispose();
    }
    contactAO.visible = false;
    leapReticle.visible = false;
    primeGauge.visible = false;
    primeOrbitGroup.visible = false;
  }

  function disposeObject(obj) {
    if (!obj) return;
    obj.traverse((child) => {
      if (child.geometry && child.geometry !== quadGeo && child.geometry !== coneGeo && child.geometry !== debrisGeo && child.geometry !== sparkGeo && child.geometry !== chevGeo) {
        child.geometry.dispose();
      }
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    });
  }

  return {
    setTheme,
    getThemePalette,
    spawnDebris,
    spawnSparks,
    spawnMuzzleFlash,
    spawnShockwave,
    spawnGroundCrack,
    spawnDustPlume,
    createFresnelHalo,
    createEnergyFieldMesh,
    disposeObject,
    updateContactAO,
    updateLeapReticle,
    updateSkillAura,
    update,
    clear
  };
}
