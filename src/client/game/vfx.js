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
    // Stylized low-poly tactical kinetic blaster: angled grip, stepped receiver/slide, rail, core vents & muzzle brake
    const mkPbr = (w, h, d, col, x, y, z, roughness, metalness, emissive = 0x000000, eInt = 0, rx = 0) => {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: col, roughness, metalness, emissive, emissiveIntensity: eInt, flatShading: true })
      );
      m.position.set(x, y, z);
      if (rx) m.rotation.x = rx;
      m.castShadow = true;
      g.add(m);
      return m;
    };
    // Angled ergonomic matte rubber grip + flared mag baseplate
    mkPbr(0.145, 0.36, 0.19, 0x111827, 0, -0.14, 0.04, 0.90, 0.08, 0, 0, 0.24);
    mkPbr(0.17, 0.055, 0.22, 0x334155, 0, -0.32, 0.00, 0.48, 0.45, 0, 0, 0.24);
    // Trigger guard frame + trigger blade
    mkPbr(0.055, 0.04, 0.22, 0x1E293B, 0, -0.07, 0.24, 0.45, 0.50);
    mkPbr(0.055, 0.12, 0.045, 0x1E293B, 0, -0.01, 0.34, 0.45, 0.50);
    mkPbr(0.04, 0.09, 0.04, 0xFACC15, 0, 0.01, 0.21, 0.35, 0.55, 0xCA8A04, 0.22, 0.22);
    // Stepped gunmetal lower receiver + under-barrel tactical rail + recoil lug
    mkPbr(0.19, 0.12, 0.72, 0x1E293B, 0, 0.08, 0.36, 0.42, 0.55);
    mkPbr(0.13, 0.055, 0.44, 0x0F172A, 0, 0.00, 0.56, 0.52, 0.48);
    mkPbr(0.16, 0.04, 0.08, 0xFACC15, 0, -0.01, 0.68, 0.35, 0.50, 0xCA8A04, 0.28);
    // Chamfered brushed-slate upper receiver slide + rear tapered tail
    mkPbr(0.21, 0.16, 0.84, 0x334155, 0, 0.20, 0.38, 0.36, 0.50);
    mkPbr(0.16, 0.055, 0.74, 0x475569, 0, 0.29, 0.38, 0.32, 0.58);
    // Gold bevel accent side plates + rear serration ribs
    mkPbr(0.23, 0.048, 0.56, 0xFACC15, 0, 0.22, 0.44, 0.30, 0.55, 0xCA8A04, 0.38);
    [0.02, 0.08, 0.14].forEach((sz) => {
      mkPbr(0.225, 0.11, 0.028, 0x0F172A, 0, 0.20, sz, 0.6, 0.35);
    });
    // Glowing cyan/amber kinetic energy core vents along both sides + power cell cylinder
    mkPbr(0.235, 0.042, 0.32, 0x22D3EE, 0, 0.15, 0.52, 0.2, 0.2, 0x06B6D4, 0.88);
    const cell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.068, 0.24, 8),
      new THREE.MeshBasicMaterial({ color: 0x38BDF8 })
    );
    cell.rotation.x = Math.PI / 2;
    cell.position.set(0, 0.16, 0.28);
    g.add(cell);
    // Raised rear iron sight notch + glowing front sight bead
    mkPbr(0.055, 0.065, 0.08, 0x1E293B, -0.055, 0.33, 0.04, 0.4, 0.5);
    mkPbr(0.055, 0.065, 0.08, 0x1E293B, 0.055, 0.33, 0.04, 0.4, 0.5);
    mkPbr(0.045, 0.075, 0.065, 0xFEF08A, 0, 0.33, 0.74, 0.2, 0.1, 0xFACC15, 0.92);
    // Stepped vented muzzle brake + glowing cyan-gold emitter ring
    mkPbr(0.18, 0.16, 0.20, 0x1E293B, 0, 0.16, 0.88, 0.38, 0.62);
    mkPbr(0.195, 0.05, 0.05, 0x0F172A, 0, 0.16, 0.86, 0.5, 0.5);
    const muzzleRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.065, 0.02, 6, 10),
      new THREE.MeshBasicMaterial({ color: 0x22D3EE })
    );
    muzzleRing.position.set(0, 0.16, 0.99);
    g.add(muzzleRing);
    muzzleLocal = new THREE.Vector3(0, 0.16, 1.08);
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
    // Articulated cyan voxel quad-rotor hunter drone held at the ready
    mk(0.42, 0.20, 0.48, 0x0F172A, 0, 0.18, 0.40);
    mk(0.24, 0.22, 0.24, 0x22D3EE, 0, 0.24, 0.40, 0x06B6D4, 0.78);
    mk(0.24, 0.10, 0.08, 0xFF5D3D, 0, 0.20, 0.65, 0xEF4444, 0.9); // visor eye
    [[-0.28, -0.26], [0.28, -0.26], [-0.28, 0.26], [0.28, 0.26]].forEach(([rx, rz]) => {
      mk(0.10, 0.08, 0.10, 0x334155, rx * 0.6, 0.20, 0.40 + rz * 0.6);
      mk(0.22, 0.05, 0.22, 0x38BDF8, rx, 0.26, 0.40 + rz, 0x0284C7, 0.55);
    });
    const bump = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.04, 5, 10, Math.PI),
      new THREE.MeshBasicMaterial({ color: 0x38BDF8 })
    );
    bump.rotation.x = Math.PI / 2;
    bump.position.set(0, 0.18, 0.56);
    g.add(bump);
    muzzleLocal = new THREE.Vector3(0, 0.2, 0.94);
  } else if (weaponId === 'gravity_well') {
    // Dark metal prongs cradling a ringed mini black-hole vortex core
    mk(0.24, 0.24, 0.56, 0x1E293B, 0, 0.12, 0.24);
    mk(0.10, 0.10, 0.46, 0x6366F1, -0.22, 0.20, 0.60);
    mk(0.10, 0.10, 0.46, 0x6366F1, 0.22, 0.20, 0.60);
    const orb = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.18, 0),
      new THREE.MeshBasicMaterial({ color: 0x05020D })
    );
    orb.position.set(0, 0.16, 0.72);
    const acc = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.035, 5, 14),
      new THREE.MeshBasicMaterial({ color: 0xA855F7 })
    );
    acc.rotation.set(Math.PI * 0.36, 0.3, 0);
    acc.position.set(0, 0.16, 0.72);
    g.add(orb, acc);
    muzzleLocal = new THREE.Vector3(0, 0.16, 0.98);
  } else if (weaponId === 'pinball_pad') {
    // Spring-loaded emerald arcade bumper with coiled ring & gold star cap
    mk(0.64, 0.14, 0.64, 0x1E293B, 0, 0.10, 0.42);
    const coil = new THREE.Mesh(
      new THREE.TorusGeometry(0.20, 0.045, 5, 10),
      new THREE.MeshBasicMaterial({ color: 0xFACC15 })
    );
    coil.rotation.x = Math.PI / 2;
    coil.position.set(0, 0.20, 0.42);
    g.add(coil);
    mk(0.50, 0.16, 0.50, 0x4ADE80, 0, 0.29, 0.42, 0x16A34A, 0.65);
    mk(0.32, 0.06, 0.10, 0xFEF08A, 0, 0.39, 0.42, 0xFACC15, 0.6);
    mk(0.10, 0.06, 0.32, 0xFEF08A, 0, 0.39, 0.42, 0xFACC15, 0.6);
    muzzleLocal = new THREE.Vector3(0, 0.24, 0.88);
  } else {
    // frost_skates: twin crisp crystalline voxel ice blades
    mk(0.34, 0.22, 0.58, 0x0EA5E9, 0, 0.16, 0.34, 0x38BDF8, 0.65);
    mk(0.08, 0.14, 0.82, 0xE0F2FE, -0.14, 0.04, 0.48, 0x7DD3FC, 0.85);
    mk(0.08, 0.14, 0.82, 0xE0F2FE, 0.14, 0.04, 0.48, 0x7DD3FC, 0.85);
    mk(0.08, 0.14, 0.14, 0xBAE6FD, -0.14, 0.12, 0.90, 0x7DD3FC, 0.8);
    mk(0.08, 0.14, 0.14, 0xBAE6FD, 0.14, 0.12, 0.90, 0x7DD3FC, 0.8);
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

// Real 3D Voxel Floor Pickup Models (replaces generic octahedron/pyramid gems)
export function buildFloorPickupModel(THREE, weaponId) {
  const g = new THREE.Group();
  if (weaponId === 'rocket_launcher' || weaponId === 'knockback_pistol' || weaponId === 'lasso_swap' || weaponId === 'tile_breaker') {
    const inner = buildBrawlWeaponModel(THREE, weaponId);
    inner.scale.setScalar(weaponId === 'rocket_launcher' ? 1.25 : 1.55);
    inner.rotation.set(0.18, Math.PI * 0.25, -0.14);
    inner.position.y = 0.08;
    g.add(inner);
    return g;
  }
  if (weaponId === 'bumper_drone') {
    const drone = createBumperDroneVisual(THREE);
    drone.scale.setScalar(0.84);
    g.add(drone);
    g.userData.rotors = drone.userData.rotors || [];
    return g;
  }
  if (weaponId === 'pinball_pad') {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.64, 0.20, 8),
      new THREE.MeshStandardMaterial({ color: 0x1E293B, roughness: 0.72, flatShading: true })
    );
    base.position.y = -0.18;
    const spring = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.26, 0.34, 8),
      new THREE.MeshStandardMaterial({ color: 0x10B981, emissive: 0x059669, emissiveIntensity: 0.65, flatShading: true })
    );
    spring.position.y = 0.02;
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.52, 0.44, 0.20, 8),
      new THREE.MeshStandardMaterial({ color: 0x4ADE80, emissive: 0x22C55E, emissiveIntensity: 0.45, flatShading: true })
    );
    cap.position.y = 0.24;
    const emblem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 0),
      new THREE.MeshBasicMaterial({ color: 0xFEF08A })
    );
    emblem.scale.set(1.2, 0.45, 1.2);
    emblem.position.y = 0.38;
    g.add(base, spring, cap, emblem);
    return g;
  }
  if (weaponId === 'gravity_well') {
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 1),
      new THREE.MeshStandardMaterial({ color: 0x1E1B4B, emissive: 0x6366F1, emissiveIntensity: 0.85, flatShading: true })
    );
    const ring1 = new THREE.Mesh(
      new THREE.TorusGeometry(0.54, 0.055, 6, 16),
      new THREE.MeshBasicMaterial({ color: 0x818CF8 })
    );
    ring1.rotation.x = Math.PI * 0.38;
    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.44, 0.045, 6, 16),
      new THREE.MeshBasicMaterial({ color: 0xC084FC })
    );
    ring2.rotation.y = Math.PI * 0.35;
    ring2.rotation.x = -Math.PI * 0.28;
    g.add(core, ring1, ring2);
    g.userData.spinRings = [ring1, ring2];
    return g;
  }
  if (weaponId === 'frost_skates') {
    const cuffMat = new THREE.MeshStandardMaterial({ color: 0x38BDF8, emissive: 0x0EA5E9, emissiveIntensity: 0.55, flatShading: true });
    const bladeMat = new THREE.MeshBasicMaterial({ color: 0xE0F2FE });
    [-0.24, 0.24].forEach((ox, idx) => {
      const boot = new THREE.Group();
      const ankle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.26), cuffMat);
      ankle.position.set(0, 0.14, -0.06);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.50), cuffMat);
      foot.position.set(0, -0.05, 0.06);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.72), bladeMat);
      blade.position.set(0, -0.18, 0.08);
      boot.add(ankle, foot, blade);
      boot.position.set(ox, 0.06, idx === 0 ? -0.06 : 0.06);
      boot.rotation.y = idx === 0 ? -0.12 : 0.12;
      g.add(boot);
    });
    return g;
  }
  const fallback = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.55, 0.55),
    new THREE.MeshStandardMaterial({ color: 0x38BDF8, emissive: 0x0EA5E9, emissiveIntensity: 0.5, flatShading: true })
  );
  g.add(fallback);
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
  // Obsidian charred outer hull / raised side rails
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x1F1A1A, roughness: 0.72, metalness: 0.18, flatShading: true });
  const magmaMat = new THREE.MeshStandardMaterial({ color: 0xF97316, emissive: 0xEA580C, emissiveIntensity: 0.95, roughness: 0.35, flatShading: true });
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xFEF08A });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.11, 2.05), hullMat);
  hull.position.set(0, -0.02, 0);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.13, 1.88), magmaMat);
  deck.position.set(0, -0.01, 0);
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.16, 1.72), coreMat);
  spine.position.set(0, 0.0, 0.02);

  // Raised obsidian side bumpers
  const railL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 1.70), hullMat);
  railL.position.set(-0.56, 0.03, -0.02);
  const railR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 1.70), hullMat);
  railR.position.set(0.56, 0.03, -0.02);

  // Angled glowing magma nose prow (+Z forward)
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.12, 0.42), magmaMat);
  nose.position.set(0, 0.04, 1.12);
  nose.rotation.x = -0.18;
  const noseTip = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.10, 0.24), coreMat);
  noseTip.position.set(0, 0.08, 1.32);
  noseTip.rotation.x = -0.22;

  // Twin rear thruster nozzles + animated flame cones (-Z back)
  const flameMatL = new THREE.MeshBasicMaterial({ color: 0xFB923C, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
  const flameMatR = new THREE.MeshBasicMaterial({ color: 0xFEF08A, transparent: true, opacity: 0.90, blending: THREE.AdditiveBlending, depthWrite: false });
  const thrusterL = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.78, 6), flameMatL);
  thrusterL.rotation.x = -Math.PI / 2;
  thrusterL.position.set(-0.28, -0.02, -1.36);
  const thrusterR = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.78, 6), flameMatR);
  thrusterR.rotation.x = -Math.PI / 2;
  thrusterR.position.set(0.28, -0.02, -1.36);

  // Under-glow hover halo (gives immediate visual separation off the arena floor)
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xF97316,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const glowRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 1.18, 16), glowMat);
  glowRing.rotation.x = -Math.PI / 2;
  glowRing.position.set(0, -0.14, 0);

  g.add(hull, deck, spine, railL, railR, nose, noseTip, thrusterL, thrusterR, glowRing);
  g.userData.thrusters = [thrusterL, thrusterR];
  g.userData.glowRing = glowRing;
  g.userData.glowMat = glowMat;
  parent.add(g);
  return g;
}

export function createBumperDroneVisual(THREE) {
  const grp = new THREE.Group();
  grp.userData.isDrone = true;
  const armorMat = new THREE.MeshStandardMaterial({ color: 0x0F172A, roughness: 0.38, metalness: 0.55, flatShading: true });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.4, flatShading: true });
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x22D3EE, emissive: 0x06B6D4, emissiveIntensity: 0.85, flatShading: true });
  const visorMat = new THREE.MeshBasicMaterial({ color: 0xFF5D3D });
  const bladeMat = new THREE.MeshBasicMaterial({ color: 0xBAE6FD, transparent: true, opacity: 0.88 });

  // Central armored chassis + glowing top power core + menacing targeting visor
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.30, 0.74), armorMat);
  chassis.castShadow = true;
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.48), trimMat);
  canopy.position.y = 0.20;
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.20, 0), coreMat);
  core.position.y = 0.32;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.12, 0.10), visorMat);
  visor.position.set(0, 0.02, 0.39);
  const eyePupil = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.12), new THREE.MeshBasicMaterial({ color: 0xFEF08A }));
  eyePupil.position.set(0, 0.02, 0.41);
  const thruster = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.16), new THREE.MeshBasicMaterial({ color: 0x38BDF8 }));
  thruster.position.set(0, -0.02, -0.40);
  grp.add(chassis, canopy, core, visor, eyePupil, thruster);

  // Curved front shock-bumper energy arc (+Z)
  const bumper = new THREE.Mesh(
    new THREE.TorusGeometry(0.66, 0.08, 6, 14, Math.PI),
    new THREE.MeshBasicMaterial({ color: 0x38BDF8 })
  );
  bumper.rotation.x = Math.PI / 2;
  bumper.position.set(0, -0.02, 0.10);
  const bumperCore = new THREE.Mesh(
    new THREE.TorusGeometry(0.66, 0.04, 5, 14, Math.PI * 0.85),
    new THREE.MeshBasicMaterial({ color: 0xFEF08A })
  );
  bumperCore.rotation.x = Math.PI / 2;
  bumperCore.rotation.z = Math.PI * 0.075;
  bumperCore.position.set(0, -0.02, 0.10);
  grp.add(bumper, bumperCore);

  // 4 diagonal angled arms with spinning 2-blade voxel rotors
  const rotors = [];
  const offsets = [[-0.50, -0.46], [0.50, -0.46], [-0.50, 0.46], [0.50, 0.46]];
  offsets.forEach(([ox, oz]) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, 0.56), trimMat);
    arm.position.set(ox * 0.55, 0.08, oz * 0.55);
    arm.lookAt(ox, 0.14, oz);
    grp.add(arm);

    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.16, 6), armorMat);
    pod.position.set(ox, 0.14, oz);
    grp.add(pod);

    const guard = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.032, 5, 10),
      new THREE.MeshBasicMaterial({ color: 0x22D3EE })
    );
    guard.rotation.x = Math.PI / 2;
    guard.position.set(ox, 0.22, oz);
    grp.add(guard);

    const rotorGrp = new THREE.Group();
    rotorGrp.position.set(ox, 0.24, oz);
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.035, 0.08), bladeMat);
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.035, 0.48), bladeMat);
    rotorGrp.add(b1, b2);
    grp.add(rotorGrp);
    rotors.push(rotorGrp);
  });

  grp.userData.rotors = rotors;
  grp.userData.core = core;
  return grp;
}

export function createFrostSkatesVisual(THREE, runnerRig) {
  const skates = [];
  if (runnerRig && runnerRig.legL && runnerRig.legR) {
    const cuffMat = new THREE.MeshStandardMaterial({ color: 0x38BDF8, emissive: 0x0284C7, emissiveIntensity: 0.75, flatShading: true });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x7DD3FC, emissive: 0x0EA5E9, emissiveIntensity: 0.45, transparent: true, opacity: 0.88, flatShading: true });
    const bladeMat = new THREE.MeshBasicMaterial({ color: 0xE0F2FE });
    [runnerRig.legL, runnerRig.legR].forEach((leg) => {
      const sg = new THREE.Group();
      sg.visible = false;
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.16, 0.50), cuffMat);
      cuff.position.set(0, -0.88, 0);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.16, 0.78), bootMat);
      sole.position.set(0, -1.08, 0.12);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.16, 0.94), bladeMat);
      blade.position.set(0, -1.24, 0.16);
      const toePick = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.16), bladeMat);
      toePick.position.set(0, -1.14, 0.62);
      sg.add(cuff, sole, blade, toePick);
      leg.add(sg);
      skates.push(sg);
    });
  }
  return {
    setVisible(v) {
      const show = Boolean(v);
      skates.forEach((s) => { s.visible = show; });
    }
  };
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
  const activeSpecialFx = [];
  const MAX_SPECIAL_FX = 24;

  function pushSpecialFx(grp, dur, updateFn) {
    while (activeSpecialFx.length >= MAX_SPECIAL_FX) {
      const old = activeSpecialFx.shift();
      vfxGroup.remove(old.grp);
      disposeObject(old.grp);
    }
    vfxGroup.add(grp);
    activeSpecialFx.push({ grp, age: 0, dur, updateFn });
  }

  function spawnOverclockRibbon(x, y, z, vx, vz, speed = 10) {
    const yaw = Math.atan2(vx, vz);
    const len = Math.max(0.85, Math.min(1.9, speed * 0.14));
    const grp = new THREE.Group();
    grp.position.set(x, y, z);
    grp.rotation.y = yaw;
    const ribGeo = new THREE.BoxGeometry(0.11, 0.08, len);
    const ribMatA = new THREE.MeshBasicMaterial({
      color: 0x4ADE80,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const ribMatB = new THREE.MeshBasicMaterial({
      color: 0xDCFCE7,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const rL = new THREE.Mesh(ribGeo, ribMatA);
    rL.position.set(-0.34, 0.92, -len * 0.55);
    const rR = new THREE.Mesh(ribGeo, ribMatA);
    rR.position.set(0.34, 0.92, -len * 0.55);
    const hL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, len * 0.75), ribMatB);
    hL.position.set(-0.20, 0.16, -len * 0.45);
    const hR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, len * 0.75), ribMatB);
    hR.position.set(0.20, 0.16, -len * 0.45);
    grp.add(rL, rR, hL, hR);
    pushSpecialFx(grp, 0.24, (p) => {
      const f = Math.max(0, 1 - p);
      ribMatA.opacity = 0.78 * f;
      ribMatB.opacity = 0.65 * f;
      grp.scale.set(1 - p * 0.35, 1, 1 + p * 0.45);
    });
  }

  // Refined stylized-tactical voxel collision/impact VFX (zero childish shapes; crisp layered contrast)
  function spawnImpactEffect(style, x, z, radius = 3.2, colorHex = 0xFACC15, opts = {}) {
    const clampR = typeof opts.clampRadius === 'number' ? opts.clampRadius : null;
    const dirX = Number.isFinite(opts.dirX) ? opts.dirX : 0;
    const dirZ = Number.isFinite(opts.dirZ) ? opts.dirZ : 1;
    const aimYaw = Math.atan2(dirX, dirZ);

    if (style === 'chrono_blink') {
      const fromX = Number.isFinite(opts.fromX) ? opts.fromX : x;
      const fromZ = Number.isFinite(opts.fromZ) ? opts.fromZ : z;
      const dist = Math.hypot(x - fromX, z - fromZ);
      const travelYaw = dist > 0.2 ? Math.atan2(x - fromX, z - fromZ) : (opts.yaw || 0);

      // Departure compass ring flash
      if (dist > 0.4) {
        spawnShockwave(fromX, fromZ, 0x38BDF8, 1.8, { heavy: false, themed: false });
        // 6 curved translucent cyan-white voxel runner ghost afterimage silhouettes
        const ghostCount = 6;
        const gMatBase = new THREE.MeshBasicMaterial({
          color: 0x7DD3FC,
          transparent: true,
          opacity: 0.56,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        });
        const gWireMat = new THREE.MeshBasicMaterial({
          color: 0xE0F2FE,
          transparent: true,
          opacity: 0.72,
          wireframe: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        });
        const sideX = Math.cos(travelYaw);
        const sideZ = -Math.sin(travelYaw);
        for (let gi = 0; gi < ghostCount; gi++) {
          const u = gi / (ghostCount - 1);
          const arcOff = Math.sin(u * Math.PI) * Math.min(1.6, dist * 0.28);
          const gx = fromX + (x - fromX) * u + sideX * arcOff;
          const gz = fromZ + (z - fromZ) * u + sideZ * arcOff;
          const gy = Math.sin(u * Math.PI) * 0.55;
          const gg = new THREE.Group();
          gg.position.set(gx, gy, gz);
          gg.rotation.y = travelYaw;
          const gm = gMatBase.clone();
          const wm = gWireMat.clone();
          const addPart = (w, h, d, px, py, pz, rx = 0) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), gm);
            m.position.set(px, py, pz);
            m.rotation.x = rx;
            const wmMesh = new THREE.Mesh(new THREE.BoxGeometry(w * 1.03, h * 1.03, d * 1.03), wm);
            m.add(wmMesh);
            gg.add(m);
          };
          const stride = gi % 2 === 0 ? 0.45 : -0.45;
          addPart(0.56, 0.52, 0.46, 0, 1.56, 0); // head
          addPart(0.64, 0.68, 0.34, 0, 0.96, 0); // torso
          addPart(0.20, 0.58, 0.20, -0.42, 0.92, 0, -stride); // armL
          addPart(0.20, 0.58, 0.20, 0.42, 0.92, 0, stride); // armR
          addPart(0.24, 0.58, 0.24, -0.18, 0.34, 0, stride); // legL
          addPart(0.24, 0.58, 0.24, 0.18, 0.34, 0, -stride); // legR
          const delay = u * 0.22;
          pushSpecialFx(gg, 0.58 + delay, (p) => {
            const localP = Math.max(0, (p * (0.58 + delay) - delay) / 0.58);
            const alpha = Math.max(0, (1 - localP) * (0.28 + 0.45 * u));
            gm.opacity = alpha * 0.62;
            wm.opacity = alpha * 0.85;
            gg.position.y = gy + localP * 0.25;
          });
        }
        gMatBase.dispose();
        gWireMat.dispose();
      }

      // Arrival segmented pixel ring burst + flying obsidian/brass/cyan clock-dial arc shards
      spawnShockwave(x, z, 0x7DD3FC, Math.max(2.6, radius * 0.95), { heavy: false, themed: false });
      spawnSparks(x, 0.65, z, 0xE0F2FE, 22, 6.8, 9.2, { themed: false });

      const arrivalGrp = new THREE.Group();
      arrivalGrp.position.set(x, 0.18, z);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xE0F2FE,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const ringSegs = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const seg = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.10, 0.20), ringMat);
        seg.position.set(Math.cos(a) * 1.4, 0, Math.sin(a) * 1.4);
        seg.rotation.y = -a + Math.PI / 2;
        arrivalGrp.add(seg);
        ringSegs.push({ mesh: seg, ang: a });
      }
      const shardMats = [
        new THREE.MeshStandardMaterial({ color: 0x1E293B, roughness: 0.5, metalness: 0.6, flatShading: true }),
        new THREE.MeshStandardMaterial({ color: 0xD9A441, roughness: 0.35, metalness: 0.72, flatShading: true }),
        new THREE.MeshBasicMaterial({ color: 0x38BDF8 })
      ];
      const shards = [];
      for (let si = 0; si < 14; si++) {
        const a = (si / 14) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
        const spd = 4.2 + Math.random() * 4.0;
        const sm = new THREE.Mesh(
          new THREE.BoxGeometry(0.32 + Math.random() * 0.26, 0.16, 0.28 + Math.random() * 0.18),
          shardMats[si % shardMats.length]
        );
        sm.position.set(Math.cos(a) * 1.1, 0.25, Math.sin(a) * 1.1);
        arrivalGrp.add(sm);
        shards.push({
          mesh: sm,
          vx: Math.cos(a) * spd,
          vy: 3.4 + Math.random() * 3.8,
          vz: Math.sin(a) * spd,
          rx: (Math.random() - 0.5) * 9,
          rz: (Math.random() - 0.5) * 9,
          x: sm.position.x,
          y: sm.position.y,
          z: sm.position.z
        });
      }
      let lastP = 0;
      pushSpecialFx(arrivalGrp, 0.62, (p) => {
        const stepDt = Math.max(0, (p - lastP) * 0.62);
        lastP = p;
        const rr = 1.1 + p * radius * 0.95;
        ringSegs.forEach((rs) => {
          rs.mesh.position.set(Math.cos(rs.ang) * rr, p * 0.18, Math.sin(rs.ang) * rr);
          rs.mesh.scale.set(1 + p * 0.35, Math.max(0.1, 1 - p * 0.8), 1);
        });
        ringMat.opacity = Math.max(0, 0.95 * (1 - p));
        shards.forEach((sh) => {
          sh.vy -= 18 * stepDt;
          sh.x += sh.vx * stepDt;
          sh.y = Math.max(0.06, sh.y + sh.vy * stepDt);
          sh.z += sh.vz * stepDt;
          sh.mesh.position.set(sh.x, sh.y, sh.z);
          sh.mesh.rotation.x += sh.rx * stepDt;
          sh.mesh.rotation.z += sh.rz * stepDt;
          sh.mesh.scale.setScalar(Math.max(0.08, 1 - p * 0.85));
        });
      });
      return;
    }

    if (style === 'shockwave_whip') {
      // Option C — Dual Cross-Slash Ribbon Whip (NormalBlending saturated crimson/coral/gold, upright diagonal stepped voxel crescents along +Z, following airborne originY)
      const originY = Number.isFinite(opts.originY) ? Math.max(0, opts.originY) : 0;
      const whipR = Math.max(5.0, radius);
      const grp = new THREE.Group();
      grp.position.set(x, originY, z);
      grp.rotation.y = aimYaw;

      const crossZ = Math.max(2.55, whipR * 0.44);
      const tipZ = Math.max(4.7, whipR * 0.78);
      const crossY = 1.25;

      // NormalBlending materials keep crimson/coral/gold rich and saturated (no additive whiteout blob!)
      const matCrimson = new THREE.MeshBasicMaterial({ color: 0xE11D48, transparent: true, opacity: 1.0, toneMapped: false });
      const matCoral = new THREE.MeshBasicMaterial({ color: 0xFB7185, transparent: true, opacity: 1.0, toneMapped: false });
      const matGold = new THREE.MeshBasicMaterial({ color: 0xFBBF24, transparent: true, opacity: 1.0, toneMapped: false });
      const matWhite = new THREE.MeshBasicMaterial({ color: 0xFFFBEB, transparent: true, opacity: 1.0, toneMapped: false });

      // 1) Two crisp crossing voxel cord lashes anchored at left & right hands
      const segsPerLash = 16;
      const lashes = [];
      [-1, 1].forEach((side) => {
        const curve = new THREE.CubicBezierCurve3(
          new THREE.Vector3(side * 0.45, 1.0, 0.45),
          new THREE.Vector3(side * 1.12, side < 0 ? 0.68 : 1.42, crossZ * 0.56),
          new THREE.Vector3(-side * 0.08, crossY, crossZ),
          new THREE.Vector3(-side * 1.85, side < 0 ? 2.25 : 0.42, tipZ * 0.92)
        );
        const segItems = [];
        for (let i = 0; i < segsPerLash; i++) {
          const u = i / (segsPerLash - 1);
          const pos = curve.getPoint(u);
          const tan = curve.getTangent(u);
          const segGrp = new THREE.Group();
          segGrp.position.copy(pos);
          segGrp.lookAt(pos.clone().add(tan));
          const colMat = u < 0.34 ? matCrimson : u < 0.68 ? matCoral : matGold;
          const sz = 0.14 + Math.sin(u * Math.PI) * 0.10;
          const outer = new THREE.Mesh(new THREE.BoxGeometry(sz * 1.15, sz * 0.85, 0.36), colMat);
          const core = new THREE.Mesh(new THREE.BoxGeometry(sz * 0.40, sz * 0.30, 0.40), matWhite);
          segGrp.add(outer, core);
          grp.add(segGrp);
          segItems.push({ grp: segGrp, u, basePos: pos.clone() });
        }
        lashes.push(segItems);
      });

      // 2) Two true 3D upright/diagonal stepped voxel crescent blades (NO flat horizontal RingGeometry!)
      const buildSteppedVoxelCrescent = (tiltZ, arcRadius) => {
        const cg = new THREE.Group();
        cg.position.set(0, crossY + 0.10, crossZ + 0.45);
        cg.rotation.z = tiltZ;
        const count = 18;
        const span = Math.PI * 0.70; // ~126° wide crescent
        for (let i = 0; i < count; i++) {
          const u = i / (count - 1);
          const a = -span * 0.5 + u * span;
          const taper = Math.max(0.28, Math.sin(u * Math.PI));
          // Crescent lies in local X-Z curving forward (+Z) and tilted diagonally in 3D via rotation.z
          const bx = Math.sin(a) * arcRadius;
          const bz = (Math.cos(a) - 0.55) * arcRadius * 0.92;
          const seg = new THREE.Group();
          seg.position.set(bx, 0, bz);
          seg.rotation.y = a;

          // Stepped chunky crimson outer block
          const outerBlock = new THREE.Mesh(
            new THREE.BoxGeometry(0.42 * taper, 0.22 * taper, 0.52 * taper),
            matCrimson
          );
          outerBlock.position.z = -0.14 * taper;
          // Coral mid step
          const midBlock = new THREE.Mesh(
            new THREE.BoxGeometry(0.36 * taper, 0.18 * taper, 0.36 * taper),
            matCoral
          );
          midBlock.position.z = 0.06 * taper;
          // Warm gold inner step
          const goldBlock = new THREE.Mesh(
            new THREE.BoxGeometry(0.30 * taper, 0.14 * taper, 0.24 * taper),
            matGold
          );
          goldBlock.position.z = 0.22 * taper;
          // Thin hot-white leading front edge
          const edgeBlock = new THREE.Mesh(
            new THREE.BoxGeometry(0.26 * taper, 0.10 * taper, 0.12 * taper),
            matWhite
          );
          edgeBlock.position.z = 0.34 * taper;

          seg.add(outerBlock, midBlock, goldBlock, edgeBlock);
          cg.add(seg);
        }
        return cg;
      };

      const cBladeA = buildSteppedVoxelCrescent(0.72, 2.25);  // +41° diagonal slash
      const cBladeB = buildSteppedVoxelCrescent(-0.72, 2.25); // -41° diagonal slash
      grp.add(cBladeA, cBladeB);

      // 3) Fluttering crimson, coral & gold pixel cube embers streaming forward along +Z
      const embers = [];
      for (let ei = 0; ei < 22; ei++) {
        const emMat = ei % 3 === 0 ? matGold : ei % 2 === 0 ? matCoral : matCrimson;
        const emSize = 0.11 + (ei % 3) * 0.04;
        const em = new THREE.Mesh(new THREE.BoxGeometry(emSize, emSize, emSize), emMat);
        const startZ = 1.6 + Math.random() * 2.8;
        const startX = (Math.random() - 0.5) * 3.2;
        const startY = 0.35 + Math.random() * 1.95;
        em.position.set(startX, startY, startZ);
        grp.add(em);
        embers.push({
          mesh: em,
          x: startX,
          y: startY,
          z: startZ,
          vx: (Math.random() - 0.5) * 3.6,
          vy: (Math.random() - 0.25) * 2.4,
          vz: 3.4 + Math.random() * 4.4
        });
      }

      // Forward-only crisp gold/crimson sparks right at the slash front (zero dust blob on the runner!)
      spawnSparks(x + dirX * (crossZ + 0.9), originY + 1.15, z + dirZ * (crossZ + 0.9), 0xFBBF24, 14, 7.5, 9.5, { themed: false });
      spawnSparks(x + dirX * (crossZ + 1.4), originY + 1.0, z + dirZ * (crossZ + 1.4), 0xE11D48, 14, 7.0, 9.0, { themed: false });

      let lastP = 0;
      pushSpecialFx(grp, 0.46, (p) => {
        const sDt = Math.max(0, (p - lastP) * 0.46);
        lastP = p;
        const extend = Math.min(1, p * 3.8);
        const fade = Math.max(0, 1 - Math.max(0, p - 0.38) / 0.62);

        // Extend both crossing voxel cords cleanly from hands through the X
        lashes.forEach((segItems) => {
          segItems.forEach((item) => {
            const vis = Math.max(0, Math.min(1, (extend - item.u * 0.62) / 0.25));
            item.grp.visible = vis > 0.01;
            item.grp.scale.setScalar(Math.max(0.05, vis));
            item.grp.position.z = item.basePos.z + p * 0.55 * item.u;
          });
        });

        // Both upright diagonal stepped voxel crescent blades surge forward from z=2.4 -> 5.2
        const surgeZ = 2.4 + p * 2.8;
        const bScale = 0.72 + p * 0.42;
        cBladeA.position.z = surgeZ;
        cBladeB.position.z = surgeZ;
        cBladeA.scale.setScalar(bScale);
        cBladeB.scale.setScalar(bScale);

        // Stream fluttering pixel embers forward
        embers.forEach((em) => {
          em.x += em.vx * sDt;
          em.y = Math.max(-originY + 0.14, em.y + em.vy * sDt);
          em.z += em.vz * sDt;
          em.mesh.position.set(em.x, em.y, em.z);
          em.mesh.rotation.x += 0.24;
          em.mesh.rotation.y += 0.20;
          em.mesh.scale.setScalar(Math.max(0.05, fade));
        });

        matCrimson.opacity = fade;
        matCoral.opacity = fade;
        matGold.opacity = fade;
        matWhite.opacity = fade;
      });

      // Split-core glowing projectile halves at cleared enemy projectiles
      if (Array.isArray(opts.slicedProjectiles)) {
        opts.slicedProjectiles.forEach((sp) => {
          const spY = Number.isFinite(sp.y) ? sp.y : originY + 1.0;
          const sGrp = new THREE.Group();
          sGrp.position.set(sp.x, spY, sp.z);
          const shellMat = new THREE.MeshStandardMaterial({
            color: 0x3B2F4A,
            emissive: 0xF59E0B,
            emissiveIntensity: 0.95,
            flatShading: true,
            transparent: true,
            opacity: 1
          });
          const h1 = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.26, 0.56), shellMat);
          const h2 = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.26, 0.56), shellMat);
          h1.position.y = 0.16;
          h2.position.y = -0.16;
          sGrp.add(h1, h2);
          spawnSparks(sp.x, spY, sp.z, 0xFDE047, 12, 7.0, 9.0, { themed: false });
          pushSpecialFx(sGrp, 0.45, (p) => {
            h1.position.set(p * 0.85, 0.16 + p * 1.05, p * 0.4);
            h1.rotation.z += 0.24;
            h2.position.set(-p * 0.85, -0.16 - p * 0.35, p * 0.4);
            h2.rotation.z -= 0.24;
            shellMat.opacity = Math.max(0, 1 - p);
          });
        });
      }
      return;
    }

    if (style === 'tectonic_wall') {
      if (!opts.shatter) {
        spawnGroundCrack(x, z, radius * 0.82, 0xF59E0B, { clampRadius: clampR });
        spawnDustPlume(x, z, radius * 0.95, 0xCBD5E1, false, { themed: false });
        return;
      }
      // Violent forward basalt slab avalanche + glowing molten amber fissures
      spawnGroundCrack(x, z, Math.max(3.6, radius * 1.15), 0xFB923C, { clampRadius: clampR });
      spawnDustPlume(x + dirX * 1.1, z + dirZ * 1.1, radius * 1.15, 0xD6D3D1, true, { themed: false });
      spawnSparks(x, 1.4, z, 0xFDE047, 26, 9.0, 10.5, { themed: false });

      const shGrp = new THREE.Group();
      shGrp.position.set(x, 0, z);
      const basaltMat = new THREE.MeshStandardMaterial({ color: 0x44403C, roughness: 0.82, metalness: 0.12, flatShading: true });
      const magmaMat = new THREE.MeshBasicMaterial({ color: 0xFB923C, transparent: true, opacity: 0.95 });
      const fRot = Number.isFinite(opts.rotY) ? opts.rotY : aimYaw;
      const chunks = [];
      for (let i = 0; i < 24; i++) {
        const isMagma = i % 3 === 0;
        const bw = isMagma ? 0.34 : 0.42 + Math.random() * 0.44;
        const bh = isMagma ? 0.34 : 0.38 + Math.random() * 0.36;
        const bd = isMagma ? 0.34 : 0.36 + Math.random() * 0.34;
        const cm = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), isMagma ? magmaMat : basaltMat);
        const sideSpread = (Math.random() - 0.5) * 4.6;
        const sy = 0.5 + Math.random() * 2.5;
        const cosR = Math.cos(fRot), sinR = Math.sin(fRot);
        cm.position.set(sideSpread * cosR, sy, -sideSpread * sinR);
        shGrp.add(cm);
        const fwdSpd = 5.5 + Math.random() * 7.5;
        const latSpd = (Math.random() - 0.5) * 4.8;
        chunks.push({
          mesh: cm,
          vx: dirX * fwdSpd + cosR * latSpd,
          vy: 3.2 + Math.random() * 6.5,
          vz: dirZ * fwdSpd - sinR * latSpd,
          rx: (Math.random() - 0.5) * 10,
          ry: (Math.random() - 0.5) * 10,
          x: cm.position.x,
          y: cm.position.y,
          z: cm.position.z
        });
      }
      // Radiating molten floor crack lines
      const fMat = new THREE.MeshBasicMaterial({
        color: 0xFBBF24,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      for (let fi = 0; fi < 6; fi++) {
        const ang = fRot + (fi - 2.5) * 0.42;
        const flen = 2.6 + Math.random() * 2.2;
        const fMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, flen), fMat);
        fMesh.position.set(Math.sin(ang) * flen * 0.5, 0.11, Math.cos(ang) * flen * 0.5);
        fMesh.rotation.y = ang;
        shGrp.add(fMesh);
      }
      let lastPt = 0;
      pushSpecialFx(shGrp, 0.85, (p) => {
        const sDt = Math.max(0, (p - lastPt) * 0.85);
        lastPt = p;
        chunks.forEach((ch) => {
          ch.vy -= 22.0 * sDt;
          ch.x += ch.vx * sDt;
          ch.y += ch.vy * sDt;
          ch.z += ch.vz * sDt;
          if (ch.y < 0.2) {
            ch.y = 0.2;
            ch.vy = Math.abs(ch.vy) * 0.32;
            ch.vx *= 0.72;
            ch.vz *= 0.72;
          }
          ch.mesh.position.set(ch.x, ch.y, ch.z);
          ch.mesh.rotation.x += ch.rx * sDt;
          ch.mesh.rotation.y += ch.ry * sDt;
          ch.mesh.scale.setScalar(Math.max(0.05, p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4));
        });
        fMat.opacity = Math.max(0, 0.92 * (1 - p));
        magmaMat.opacity = Math.max(0, 0.95 * (1 - p * 0.9));
      });
      return;
    }

    if (style === 'overclock_surge') {
      const originY = Number.isFinite(opts.originY) ? Math.max(0, opts.originY) : 0;
      if (!opts.exhaust) {
        if (originY < 0.25) spawnShockwave(x, z, 0x4ADE80, radius * 1.05, { heavy: false, themed: false });
        spawnSparks(x, originY + 0.85, z, 0xDCFCE7, 18, 6.2, 8.8, { themed: false });
        return;
      }
      // Stage 2: 4-way directional ionized exhaust blast anchored at player's current altitude (originY)
      spawnSparks(x, originY + 0.55, z, 0xDCFCE7, 26, 9.5, 11.0, { themed: false });
      const eGrp = new THREE.Group();
      eGrp.position.set(x, originY + 0.28, z);
      const baseYaw = Number.isFinite(opts.yaw) ? opts.yaw : aimYaw;
      const coneMat = new THREE.MeshBasicMaterial({
        color: 0x4ADE80,
        transparent: true,
        opacity: 0.86,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const coreConeMat = new THREE.MeshBasicMaterial({
        color: 0xECFDF5,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const vaporMat = new THREE.MeshStandardMaterial({
        color: 0xBBF7D0,
        emissive: 0x22C55E,
        emissiveIntensity: 0.35,
        roughness: 0.9,
        transparent: true,
        opacity: 0.68,
        flatShading: true
      });
      const jets = [];
      for (let ji = 0; ji < 4; ji++) {
        const ang = baseYaw + Math.PI / 4 + ji * (Math.PI / 2);
        const jg = new THREE.Group();
        jg.rotation.y = ang;
        const outerCone = new THREE.Mesh(new THREE.ConeGeometry(0.68, 2.8, 4), coneMat);
        outerCone.rotation.x = Math.PI / 2;
        outerCone.position.z = 1.6;
        const innerCone = new THREE.Mesh(new THREE.ConeGeometry(0.32, 2.2, 4), coreConeMat);
        innerCone.rotation.x = Math.PI / 2;
        innerCone.position.z = 1.45;
        const puffs = [];
        for (let pi = 0; pi < 3; pi++) {
          const pf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45 + pi * 0.14, 0), vaporMat);
          pf.position.set((pi - 1) * 0.38, 0.15 + pi * 0.1, 2.1 + pi * 0.45);
          jg.add(pf);
          puffs.push(pf);
        }
        jg.add(outerCone, innerCone);
        eGrp.add(jg);
        jets.push({ grp: jg, outerCone, innerCone, puffs });
      }
      pushSpecialFx(eGrp, 0.48, (p) => {
        const reach = 0.65 + p * (radius * 0.34);
        jets.forEach((jt) => {
          jt.outerCone.position.z = 1.1 + p * radius * 0.55;
          jt.outerCone.scale.set(0.7 + p * 0.75, 0.8 + p * 0.4, 0.7 + p * 0.75);
          jt.innerCone.position.z = 0.95 + p * radius * 0.52;
          jt.puffs.forEach((pf, idx) => {
            pf.position.z = (1.6 + idx * 0.4) * reach + p * 1.1;
            pf.position.y = 0.15 + p * (0.65 + idx * 0.25);
            pf.scale.setScalar(0.7 + p * 1.15);
          });
        });
        const f = Math.max(0, 1 - p);
        coneMat.opacity = 0.86 * f;
        coreConeMat.opacity = 0.92 * f;
        vaporMat.opacity = 0.68 * Math.max(0, 1 - p * 1.08);
      });
      return;
    }

    if (style === 'vortex_swap') {
      const originY = Number.isFinite(opts.originY) ? Math.max(0, opts.originY) : 0;
      const p1x = Number.isFinite(opts.p1x) ? opts.p1x : x - 2.5;
      const p1y = Number.isFinite(opts.p1y) ? opts.p1y : originY + 1.05;
      const p1z = Number.isFinite(opts.p1z) ? opts.p1z : z;
      const p2x = Number.isFinite(opts.p2x) ? opts.p2x : x + 2.5;
      const p2y = Number.isFinite(opts.p2y) ? opts.p2y : 1.05;
      const p2z = Number.isFinite(opts.p2z) ? opts.p2z : z;
      const centerY = originY + 1.25;

      if (originY < 0.35) spawnShockwave(x, z, 0xA855F7, radius * 1.05, { heavy: false, themed: false });
      spawnSparks(x, centerY, z, 0xE879F9, 26, 9.0, 11.5, { themed: false });

      // Two opposing curved purple-and-cyan gravity tether ribbons
      const vGrp = new THREE.Group();
      const tetherMatP = new THREE.MeshBasicMaterial({
        color: 0xC084FC,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const tetherMatC = new THREE.MeshBasicMaterial({
        color: 0x22D3EE,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      [
        [p1x, p1y, p1z, 1, tetherMatP],
        [p2x, p2y, p2z, -1, tetherMatC]
      ].forEach(([sx, sy, sz, sign, mat]) => {
        const dx = x - sx, dz = z - sz;
        const midX = (sx + x) * 0.5 - dz * 0.22 * sign;
        const midZ = (sz + z) * 0.5 + dx * 0.22 * sign;
        const midY = (sy + centerY) * 0.5 + 0.85;
        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(sx, sy, sz),
          new THREE.Vector3(midX, midY, midZ),
          new THREE.Vector3(x, centerY, z)
        );
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.13, 6, false), mat);
        vGrp.add(tube);
      });

      // Geometric star-fracture implosion dome + angular violet shards
      const domeMat = new THREE.MeshBasicMaterial({
        color: 0xA855F7,
        transparent: true,
        opacity: 0.42,
        wireframe: false,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const domeWireMat = new THREE.MeshBasicMaterial({
        color: 0x67E8F9,
        transparent: true,
        opacity: 0.86,
        wireframe: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(1.55, 0), domeMat);
      dome.position.set(x, centerY, z);
      const domeWire = new THREE.Mesh(new THREE.IcosahedronGeometry(1.62, 0), domeWireMat);
      domeWire.position.set(x, centerY, z);
      vGrp.add(dome, domeWire);

      const plateMat = new THREE.MeshStandardMaterial({
        color: 0x6D28D9,
        emissive: 0xC084FC,
        emissiveIntensity: 0.85,
        flatShading: true,
        transparent: true,
        opacity: 0.92
      });
      const plates = [];
      for (let pi = 0; pi < 10; pi++) {
        const a = (pi / 10) * Math.PI * 2;
        const pl = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), plateMat);
        pl.scale.set(1.2, 0.25, 0.9);
        pl.position.set(x + Math.cos(a) * 1.4, centerY + (Math.random() - 0.5) * 0.9, z + Math.sin(a) * 1.4);
        vGrp.add(pl);
        plates.push({ mesh: pl, ang: a, y0: pl.position.y });
      }
      pushSpecialFx(vGrp, 0.50, (p) => {
        const ds = p < 0.35 ? 1.45 - p * 1.8 : 0.82 + (p - 0.35) * 1.25;
        dome.scale.setScalar(Math.max(0.25, ds));
        domeWire.scale.setScalar(Math.max(0.25, ds * 1.04));
        dome.rotation.y += 0.14;
        domeWire.rotation.x -= 0.18;
        const f = Math.max(0, 1 - p);
        domeMat.opacity = 0.42 * f;
        domeWireMat.opacity = 0.86 * f;
        tetherMatP.opacity = 0.92 * Math.max(0, 1 - p * 1.35);
        tetherMatC.opacity = 0.88 * Math.max(0, 1 - p * 1.35);
        plateMat.opacity = 0.92 * f;
        plates.forEach((pl) => {
          const rr = 0.65 + p * radius * 0.55;
          pl.mesh.position.set(x + Math.cos(pl.ang + p * 1.8) * rr, pl.y0 + p * 0.6, z + Math.sin(pl.ang + p * 1.8) * rr);
          pl.mesh.rotation.x += 0.25;
        });
      });
      return;
    }

    if (style === 'rocket_launcher') {
      // Weighty ordnance detonation: crisp flash core -> shockwave + crack -> dark charcoal smoke + shrapnel
      spawnShockwave(x, z, 0xFF5D3D, radius * 1.15, { heavy: true, themed: false });
      spawnGroundCrack(x, z, radius * 0.92, 0xF97316, { clampRadius: clampR });
      spawnDustPlume(x, z, radius * 0.95, 0x334155, true, { themed: false });
      spawnDebris(x, 0.35, z, 0x1E293B, 14, 9.8, 8.2, { themed: false });
      spawnSparks(x, 0.55, z, 0xFF5D3D, 20, 11.2, 11.8, { themed: false });

      const grp = new THREE.Group();
      grp.position.set(x, 0.35, z);
      const flashMat = new THREE.MeshBasicMaterial({ color: 0xFFFBEB, transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false });
      const flash = new THREE.Mesh(new THREE.SphereGeometry(0.85, 10, 8), flashMat);
      const heatMat = new THREE.MeshBasicMaterial({ color: 0xEA580C, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false });
      const heat = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.35, 16), heatMat);
      heat.rotation.x = -Math.PI / 2;
      grp.add(flash, heat);
      pushSpecialFx(grp, 0.34, (p) => {
        flash.scale.setScalar(0.5 + Math.pow(p, 0.45) * (radius * 0.58));
        flashMat.opacity = Math.max(0, 1 - p * 3.1);
        heat.scale.setScalar(0.75 + p * (radius * 0.9));
        heatMat.opacity = Math.max(0, 0.75 * (1 - p));
      });
      return;
    }

    if (style === 'knockback_pistol') {
      // Tight forward kinetic pulse ring + crisp muzzle flash core + needle spark spray
      const grp = new THREE.Group();
      grp.position.set(x, 0.72, z);
      grp.rotation.y = aimYaw;
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xFACC15, transparent: true, opacity: 0.95, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.42, 14), ringMat);
      const flashMat = new THREE.MeshBasicMaterial({ color: 0xFFFBEB, transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending, depthWrite: false });
      const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.14), flashMat);
      flash.rotation.y = Math.PI / 2;
      flash.position.z = 0.55;
      grp.add(ring, flash);
      for (let i = 0; i < 12; i++) {
        const idx = sparkCursor;
        sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
        const s = sparkData[idx];
        const spread = (Math.random() - 0.5) * 0.42;
        const sp = 11.0 + Math.random() * 9.0;
        s.alive = true;
        s.x = x; s.y = 0.72; s.z = z;
        s.vx = Math.sin(aimYaw + spread) * sp;
        s.vy = (Math.random() - 0.25) * 2.6;
        s.vz = Math.cos(aimYaw + spread) * sp;
        s.maxLife = 0.14 + Math.random() * 0.10;
        s.life = s.maxLife;
        s.baseScale = 0.95;
        sparkMesh.setColorAt(idx, tmpColor.setHex(i % 2 === 0 ? 0xFFFBEB : 0xFACC15));
      }
      if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
      pushSpecialFx(grp, 0.22, (p) => {
        ring.scale.setScalar(0.55 + p * 2.4);
        ring.position.z = p * 1.15;
        ringMat.opacity = Math.max(0, 1 - p);
        flash.scale.set(1 + p * 2.0, Math.max(0.15, 1 - p), 1);
        flashMat.opacity = Math.max(0, 1 - p * 2.2);
      });
      return;
    }

    if (style === 'lasso_swap') {
      // Sleek vertical phase-blink distortion bands + taut magenta laser tether snap
      const x2 = Number.isFinite(opts.x2) ? opts.x2 : x;
      const z2 = Number.isFinite(opts.z2) ? opts.z2 : z;
      const grp = new THREE.Group();
      const bands = [];
      [[x, z], [x2, z2]].forEach(([sx, sz]) => {
        const bg = new THREE.Group();
        bg.position.set(sx, 0.1, sz);
        const rMat = new THREE.MeshBasicMaterial({ color: 0xF472B6, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
        const rLow = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.72, 12), rMat);
        rLow.rotation.x = -Math.PI / 2;
        const rHi = new THREE.Mesh(new THREE.RingGeometry(0.40, 0.56, 12), rMat);
        rHi.rotation.x = -Math.PI / 2;
        rHi.position.y = 1.65;
        const streakMat = new THREE.MeshBasicMaterial({ color: 0xFDE047, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
        const streak = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.12), streakMat);
        streak.position.y = 1.1;
        bg.add(rLow, rHi, streak);
        grp.add(bg);
        bands.push({ rLow, rHi, streak, rMat, streakMat });
      });
      const dx = x2 - x, dz = z2 - z;
      const len = Math.max(0.4, Math.hypot(dx, dz));
      const ribMat = new THREE.MeshBasicMaterial({ color: 0xF9A8D4, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
      const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, len), ribMat);
      ribbon.position.set((x + x2) * 0.5, 1.0, (z + z2) * 0.5);
      ribbon.lookAt(x2, 1.0, z2);
      grp.add(ribbon);
      spawnSparks(x, 0.9, z, 0xF472B6, 10, 4.0, 5.2, { themed: false });
      spawnSparks(x2, 0.9, z2, 0xF9A8D4, 10, 4.0, 5.2, { themed: false });
      pushSpecialFx(grp, 0.28, (p) => {
        bands.forEach((b) => {
          b.rLow.scale.setScalar(0.8 + p * 1.6);
          b.rLow.position.y = 0.08 + p * 0.65;
          b.rHi.scale.setScalar(1.2 - p * 0.45);
          b.rHi.position.y = 1.65 - p * 0.75;
          b.streak.scale.set(Math.max(0.1, 1 - p), 1 + p * 0.5, Math.max(0.1, 1 - p));
          b.rMat.opacity = Math.max(0, 0.92 * (1 - p));
          b.streakMat.opacity = Math.max(0, 0.8 * (1 - p * 1.3));
        });
        ribbon.scale.set(Math.max(0.05, 1 - p), Math.max(0.05, 1 - p), 1);
        ribMat.opacity = Math.max(0, 1 - p * 1.5);
      });
      return;
    }

    if (style === 'bumper_drone') {
      // Tactical cyan EMP ground pulse + 4 crisp jagged 3D lightning filaments + blue-white sparks
      spawnShockwave(x, z, 0x22D3EE, radius * 0.92, { heavy: false, themed: false });
      const grp = new THREE.Group();
      grp.position.set(x, 0.78, z);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x67E8F9, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.58, 12), ringMat);
      ring.rotation.x = -Math.PI / 2;
      grp.add(ring);
      const bolts = [];
      for (let b = 0; b < 4; b++) {
        const ba = (b / 4) * Math.PI * 2 + Math.random() * 0.35;
        const pts = [];
        for (let s = 0; s <= 5; s++) {
          const u = s / 5;
          const j = s === 0 || s === 5 ? 0 : 0.34;
          pts.push(new THREE.Vector3(
            Math.cos(ba) * u * 2.1 + (Math.random() - 0.5) * j,
            (Math.random() - 0.5) * j * 0.9,
            Math.sin(ba) * u * 2.1 + (Math.random() - 0.5) * j
          ));
        }
        const bMat = new THREE.LineBasicMaterial({ color: b % 2 === 0 ? 0xE0F2FE : 0x22D3EE, transparent: true, opacity: 1 });
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), bMat);
        grp.add(line);
        bolts.push({ line, bMat });
      }
      spawnSparks(x, 0.78, z, 0x38BDF8, 14, 4.2, 10.2, { themed: false });
      pushSpecialFx(grp, 0.28, (p) => {
        ring.scale.setScalar(0.6 + p * 2.8);
        ringMat.opacity = Math.max(0, 0.95 * (1 - p));
        bolts.forEach(({ line, bMat }, idx) => {
          line.rotation.y = p * (idx % 2 === 0 ? 1.1 : -1.1);
          bMat.opacity = Math.max(0, 1 - p * 1.45);
        });
      });
      return;
    }

    if (style === 'gravity_well') {
      // Singularity collapse flash -> heavy lensing shockwave + dark dust vent + high-speed violet spark needles
      spawnShockwave(x, z, 0x818CF8, radius * 1.05, { heavy: true, themed: false });
      spawnDustPlume(x, z, radius * 0.85, 0x1E1B4B, false, { themed: false });
      spawnSparks(x, 0.85, z, 0xC4B5FD, 20, 6.8, 12.2, { themed: false });
      const grp = new THREE.Group();
      grp.position.set(x, 0.88, z);
      const coreMat = new THREE.MeshBasicMaterial({ color: 0x090517, transparent: true, opacity: 0.95 });
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.68, 12, 10), coreMat);
      const lensMat = new THREE.MeshBasicMaterial({ color: 0xA78BFA, transparent: true, opacity: 0.88, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const lens = new THREE.Mesh(new THREE.RingGeometry(0.75, 1.08, 20), lensMat);
      lens.rotation.x = -Math.PI / 2;
      grp.add(core, lens);
      pushSpecialFx(grp, 0.42, (p) => {
        const s = p < 0.22 ? (1.15 - p * 3.8) : (0.3 + (p - 0.22) * 3.2);
        core.scale.setScalar(Math.max(0.15, s));
        coreMat.opacity = Math.max(0, 1 - p * 1.4);
        lens.scale.setScalar(0.55 + Math.pow(p, 0.6) * (radius * 0.95));
        lensMat.opacity = Math.max(0, 0.92 * (1 - p));
      });
      return;
    }

    if (style === 'pinball_pad') {
      // Crisp octagonal kinetic pressure rings + vertical updraft air streaks + clean dust puff
      spawnDustPlume(x, z, 1.4, 0xE2E8F0, false, { themed: false });
      spawnSparks(x, 0.65, z, 0x86EFAC, 12, 12.5, 4.4, { themed: false });
      const grp = new THREE.Group();
      grp.position.set(x, 0.36, z);
      const rings = [];
      for (let k = 0; k < 2; k++) {
        const rm = new THREE.MeshBasicMaterial({ color: k === 0 ? 0x4ADE80 : 0xF8FAFC, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
        const r = new THREE.Mesh(new THREE.RingGeometry(0.78, 1.02, 8), rm);
        r.rotation.x = -Math.PI / 2;
        r.rotation.z = Math.PI / 8;
        grp.add(r);
        rings.push({ r, rm, delay: k * 0.08 });
      }
      const streaks = [];
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const sm = new THREE.MeshBasicMaterial({ color: 0xDCFCE7, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false });
        const st = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.35, 0.06), sm);
        st.position.set(Math.cos(a) * 0.85, 0.4, Math.sin(a) * 0.85);
        grp.add(st);
        streaks.push({ st, sm });
      }
      pushSpecialFx(grp, 0.42, (p) => {
        rings.forEach(({ r, rm, delay }) => {
          const u = Math.max(0, Math.min(1, (p - delay) / (1 - delay)));
          r.position.y = u * 3.4;
          r.scale.setScalar(0.72 + u * 1.15);
          rm.opacity = Math.max(0, 0.92 * (1 - u));
        });
        streaks.forEach(({ st, sm }) => {
          st.position.y = 0.4 + p * 3.8;
          sm.opacity = Math.max(0, 0.8 * (1 - p));
        });
      });
      return;
    }

    if (style === 'anchor_slam') {
      const dropStartY = Number.isFinite(opts.dropStartY) ? Math.max(3.8, opts.dropStartY) : 5.4;
      const heightMult = Number.isFinite(opts.heightMult) ? Math.max(1.0, opts.heightMult) : 1.0;
      // Distinct forged iron-plate stamp + 8 compass fault-lines + 8 heaving tilted stone slabs (zero lookalike round blast)
      spawnGroundCrack(x, z, radius * 1.05, 0xF59E0B, { clampRadius: clampR });
      spawnDustPlume(x, z, radius * (0.85 + (heightMult - 1) * 0.22), 0x475569, heightMult >= 1.25, { themed: false });
      spawnSparks(x, 0.32, z, 0xF59E0B, Math.round(14 * heightMult), 4.8 * heightMult, 6.2 * heightMult, { themed: false });
      spawnSparks(x, 0.32, z, 0x94A3B8, Math.round(12 * heightMult), 4.2, 5.2, { themed: false });

      const grp = new THREE.Group();
      grp.position.set(x, 0, z);

      // 1) Forged 3D Voxel Iron Anchor plunging straight down onto the impact point
      const anchorGrp = new THREE.Group();
      const ironDark = new THREE.MeshStandardMaterial({ color: 0x1E293B, roughness: 0.42, metalness: 0.65, flatShading: true });
      const ironSteel = new THREE.MeshStandardMaterial({ color: 0x64748B, roughness: 0.32, metalness: 0.72, flatShading: true });
      const runeAmber = new THREE.MeshBasicMaterial({ color: 0xF59E0B });
      const shank = new THREE.Mesh(new THREE.BoxGeometry(0.30, 2.35, 0.30), ironDark);
      shank.position.y = 1.25;
      const stock = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.24, 0.24), ironSteel);
      stock.position.y = 1.98;
      const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.08, 6, 8), ironSteel);
      shackle.position.y = 2.58;
      const crown = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.26, 0.36), ironDark);
      crown.position.y = 0.22;
      const rune = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.48, 0.34), runeAmber);
      rune.position.y = 1.15;
      const armL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.96, 0.26), ironDark);
      armL.position.set(-0.56, 0.56, 0);
      armL.rotation.z = -0.68;
      const armR = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.96, 0.26), ironDark);
      armR.position.set(0.56, 0.56, 0);
      armR.rotation.z = 0.68;
      const flukeL = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.50, 4), ironSteel);
      flukeL.position.set(-0.88, 0.92, 0);
      flukeL.rotation.z = -0.35;
      const flukeR = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.50, 4), ironSteel);
      flukeR.position.set(0.88, 0.92, 0);
      flukeR.rotation.z = 0.35;
      for (let c = 0; c < 3; c++) {
        const ch = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.34, 0.14), ironSteel);
        ch.position.y = 2.98 + c * 0.42;
        ch.rotation.y = (c % 2) * (Math.PI / 2);
        anchorGrp.add(ch);
      }
      anchorGrp.add(shank, stock, shackle, crown, rune, armL, armR, flukeL, flukeR);
      anchorGrp.position.y = dropStartY;
      anchorGrp.rotation.y = 0.35;
      grp.add(anchorGrp);

      // 2) Flat Stamped Octagonal Iron Shock-Plate (no expanding round ring look!)
      const plateMat = new THREE.MeshStandardMaterial({
        color: 0x1E293B,
        roughness: 0.72,
        metalness: 0.55,
        transparent: true,
        opacity: 0,
        flatShading: true
      });
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.06, 0.08, 8), plateMat);
      plate.rotation.y = Math.PI / 8;
      plate.position.y = 0.075;
      const bezelMat = new THREE.MeshBasicMaterial({
        color: 0xF59E0B,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const bezel = new THREE.Mesh(new THREE.RingGeometry(0.90, 1.05, 8), bezelMat);
      bezel.rotation.x = -Math.PI / 2;
      bezel.rotation.z = Math.PI / 8;
      bezel.position.y = 0.12;
      grp.add(plate, bezel);

      // 3) 8 Directional Compass Fault-Lines / Chain Streaks shooting outward along spokes
      const maxFaultLen = Math.max(1.8, Math.min(clampR - 0.25, radius * 1.18));
      const faults = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const fMat = new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0xF59E0B : 0x475569,
          transparent: true,
          opacity: 0,
          depthWrite: false
        });
        const fMesh = new THREE.Mesh(new THREE.BoxGeometry(i % 2 === 0 ? 0.16 : 0.24, 0.055, 1.0), fMat);
        fMesh.position.set(0, 0.115, 0);
        fMesh.rotation.y = -a + Math.PI / 2;
        grp.add(fMesh);
        faults.push({ fMesh, fMat, a, len: maxFaultLen * (i % 2 === 0 ? 1.0 : 0.76) });
      }

      // 4) 8 Heaving Tilted Dark-Stone Slab Chunks around the perimeter (distinct from round rings/spikes)
      const slabGeo = new THREE.BoxGeometry(0.84, 0.30, 0.66);
      const aoGeo = new THREE.CircleGeometry(0.56, 8);
      const slabR = Math.max(1.35, Math.min(clampR - 0.4, radius * 0.78));
      const slabs = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const sx = Math.cos(a) * slabR;
        const sz = Math.sin(a) * slabR;
        const sMat = i % 2 === 0 ? ironDark : ironSteel;
        const slab = new THREE.Mesh(slabGeo, sMat);
        slab.position.set(sx, -0.35, sz);
        slab.rotation.set(Math.sin(a) * 0.46, -a, -Math.cos(a) * 0.46);
        const aoMat = new THREE.MeshBasicMaterial({ color: 0x090D16, transparent: true, opacity: 0, depthWrite: false });
        const ao = new THREE.Mesh(aoGeo, aoMat);
        ao.rotation.x = -Math.PI / 2;
        ao.position.set(sx, 0.085, sz);
        grp.add(ao, slab);
        slabs.push({ slab, aoMat, off: (i % 2) * 0.035, peakY: 0.28 + (i % 3) * 0.10 });
      }

      pushSpecialFx(grp, 0.94, (p) => {
        // Plunge -> weighty micro-bounce -> hold embedded -> sink back down
        if (p < 0.15) {
          const t = p / 0.15;
          anchorGrp.position.y = dropStartY * (1 - t * t);
        } else if (p < 0.24) {
          const t = (p - 0.15) / 0.09;
          anchorGrp.position.y = Math.sin(t * Math.PI) * (0.26 * Math.min(1.8, heightMult));
        } else if (p < 0.65) {
          anchorGrp.position.y = 0;
        } else {
          const t = (p - 0.65) / 0.35;
          anchorGrp.position.y = -2.85 * t * t;
        }
        anchorGrp.scale.setScalar(p > 0.85 ? Math.max(0.1, 1 - (p - 0.85) / 0.15) : 1);

        // Stamped octagonal iron shock-plate (snaps flat on impact, holds, dissolves cleanly)
        if (p < 0.14) {
          plateMat.opacity = 0;
          bezelMat.opacity = 0;
        } else {
          const u = Math.min(1, (p - 0.14) / 0.86);
          const snap = Math.min(1, (p - 0.14) / 0.10);
          const sc = (0.35 + (1 - Math.pow(1 - snap, 3)) * 0.65) * radius * 0.82;
          plate.scale.set(sc, 1, sc);
          bezel.scale.setScalar(sc);
          const fade = u < 0.55 ? 1.0 : Math.max(0, 1 - (u - 0.55) / 0.45);
          plateMat.opacity = 0.78 * fade;
          bezelMat.opacity = 0.92 * fade;
        }

        // 8 compass fault-lines shooting rapidly outward along spokes
        faults.forEach(({ fMesh, fMat, a, len }) => {
          if (p < 0.14) {
            fMat.opacity = 0;
            return;
          }
          const u = Math.min(1, (p - 0.14) / 0.86);
          const reach = Math.min(1, (p - 0.14) / 0.16);
          const curLen = Math.max(0.15, len * (1 - Math.pow(1 - reach, 3)));
          fMesh.scale.set(1, 1, curLen);
          fMesh.position.set(Math.cos(a) * (curLen * 0.5), 0.115, Math.sin(a) * (curLen * 0.5));
          fMat.opacity = u < 0.45 ? 0.94 : Math.max(0, 0.94 * (1 - (u - 0.45) / 0.55));
        });

        // Heaving tilted stone slab chunks
        slabs.forEach(({ slab, aoMat, off, peakY }) => {
          const s0 = 0.16 + off;
          if (p < s0) {
            slab.position.y = -0.35;
            aoMat.opacity = 0;
          } else if (p < s0 + 0.16) {
            const t = (p - s0) / 0.16;
            const ease = 1 - Math.pow(1 - t, 3);
            slab.position.y = -0.35 + ease * (0.35 + peakY);
            aoMat.opacity = 0.45 * ease;
          } else if (p < 0.60) {
            slab.position.y = peakY;
            aoMat.opacity = 0.45;
          } else {
            const t = (p - 0.60) / 0.40;
            slab.position.y = peakY - t * t * (0.35 + peakY);
            aoMat.opacity = Math.max(0, 0.45 * (1 - t));
          }
        });
      });
      return;
    }

    if (style === 'grapple_slingshot') {
      // Sleek kinetic air-shear burst: dual curved slash blades + tight shock ring + recoiling cable snap filaments + dust
      spawnShockwave(x, z, 0x22D3EE, radius * 0.85, { heavy: false, themed: false });
      spawnDustPlume(x, z, radius * 0.55, 0xCBD5E1, false, { themed: false });
      const grp = new THREE.Group();
      grp.position.set(x, 0.55, z);
      grp.rotation.y = aimYaw;

      const bladeAMat = new THREE.MeshBasicMaterial({ color: 0xE0F2FE, transparent: true, opacity: 0.96, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const bladeA = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.32, 18, 1, -0.78, 1.56), bladeAMat);
      bladeA.rotation.x = -Math.PI / 2;
      bladeA.rotation.z = -Math.PI / 2;

      const bladeBMat = new THREE.MeshBasicMaterial({ color: 0x06B6D4, transparent: true, opacity: 0.78, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const bladeB = new THREE.Mesh(new THREE.RingGeometry(1.12, 1.58, 18, 1, -0.95, 1.9), bladeBMat);
      bladeB.rotation.x = -Math.PI / 2;
      bladeB.rotation.z = -Math.PI / 2;
      bladeB.position.y = -0.14;

      const filaments = [];
      [-0.45, 0, 0.45].forEach((ox, idx) => {
        const fm = new THREE.MeshBasicMaterial({ color: idx === 1 ? 0xFFFBEB : 0x38BDF8, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
        const fil = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 1.85), fm);
        fil.position.set(ox, 0.12 + (idx === 1 ? 0.14 : 0), -0.85);
        grp.add(fil);
        filaments.push({ fil, fm });
      });

      grp.add(bladeA, bladeB);

      // Directional metallic spark fan along reel vector
      for (let i = 0; i < 16; i++) {
        const idx = sparkCursor;
        sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
        const s = sparkData[idx];
        const spread = (Math.random() - 0.5) * 1.1;
        const sp = 8.5 + Math.random() * 9.5;
        s.alive = true;
        s.x = x; s.y = 0.6; s.z = z;
        s.vx = Math.sin(aimYaw + spread) * sp;
        s.vy = 1.5 + Math.random() * 4.2;
        s.vz = Math.cos(aimYaw + spread) * sp;
        s.maxLife = 0.18 + Math.random() * 0.14;
        s.life = s.maxLife;
        s.baseScale = 0.85;
        sparkMesh.setColorAt(idx, tmpColor.setHex(i % 3 === 0 ? 0xFFFBEB : 0x22D3EE));
      }
      if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

      pushSpecialFx(grp, 0.30, (p) => {
        const ease = 1 - Math.pow(1 - p, 2.5);
        bladeA.scale.setScalar(0.65 + ease * 1.85);
        bladeA.position.z = ease * 0.95;
        bladeAMat.opacity = Math.max(0, 0.96 * (1 - p));
        bladeB.scale.setScalar(0.55 + ease * 2.15);
        bladeB.position.z = ease * 0.55;
        bladeBMat.opacity = Math.max(0, 0.78 * (1 - p * 1.15));
        filaments.forEach(({ fil, fm }) => {
          fil.position.z = -0.85 - ease * 1.45;
          fil.scale.set(1, 1, Math.max(0.2, 1 - p * 0.65));
          fm.opacity = Math.max(0, 0.92 * (1 - p * 1.4));
        });
      });
      return;
    }

    if (style === 'meteor_surf') {
      // Distinct METEOR CRASH!: directional molten crescent wave + charred scorch crack + coal/magma debris + rising fiery collars + dark ash plume
      const aimYaw = Math.atan2(opts.dirX ?? 0, opts.dirZ ?? 1);
      spawnGroundCrack(x, z, radius * 1.08, 0xEA580C, { clampRadius: clampR });
      spawnDebris(x, 0.35, z, 0x1C1917, 16, 8.8, 7.6, { themed: false });
      spawnDebris(x, 0.45, z, 0xEA580C, 8, 7.2, 6.2, { themed: false });
      spawnSparks(x, 0.55, z, 0xFDE047, 22, 9.5, 11.4, { themed: false });
      spawnDustPlume(x, z, Math.max(2.2, radius * 0.65), 0x292524, true);

      const grp = new THREE.Group();
      grp.position.set(x, 0.18, z);
      grp.rotation.y = aimYaw;

      // Forward-sweeping molten flame crescent arc (distinct from hulk_leap sphere & anchor_slam iron plate)
      const arcMat = new THREE.MeshBasicMaterial({
        color: 0xFB923C,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const arc = new THREE.Mesh(new THREE.RingGeometry(radius * 0.24, radius * 0.56, 20, 1, -Math.PI * 0.62, Math.PI * 1.24), arcMat);
      arc.rotation.x = -Math.PI / 2;
      arc.rotation.z = Math.PI / 2;
      arc.position.z = 0.25;
      grp.add(arc);

      const rimMat = new THREE.MeshBasicMaterial({
        color: 0xFEF08A,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const rim = new THREE.Mesh(new THREE.RingGeometry(radius * 0.42, radius * 0.52, 20, 1, -Math.PI * 0.52, Math.PI * 1.04), rimMat);
      rim.rotation.x = -Math.PI / 2;
      rim.rotation.z = Math.PI / 2;
      rim.position.set(0, 0.12, 0.35);
      grp.add(rim);

      // Twin rising ember collars
      const collarMatA = new THREE.MeshBasicMaterial({ color: 0xF97316, transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const collarA = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.36, 0.11, 6, 18), collarMatA);
      collarA.rotation.x = Math.PI / 2;
      const collarMatB = new THREE.MeshBasicMaterial({ color: 0xFACC15, transparent: true, opacity: 0.82, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const collarB = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.24, 0.08, 6, 18), collarMatB);
      collarB.rotation.x = Math.PI / 2;
      grp.add(collarA, collarB);

      pushSpecialFx(grp, 0.52, (p) => {
        const ease = 1 - Math.pow(1 - p, 2.6);
        arc.scale.setScalar(0.65 + ease * 1.55);
        arc.position.z = 0.25 + ease * 1.15;
        arcMat.opacity = Math.max(0, 0.94 * (1 - p));
        rim.scale.setScalar(0.7 + ease * 1.65);
        rim.position.z = 0.35 + ease * 1.35;
        rimMat.opacity = Math.max(0, 0.95 * (1 - p * 1.18));
        collarA.position.y = 0.15 + ease * 2.2;
        collarA.scale.setScalar(0.85 + ease * 1.35);
        collarMatA.opacity = Math.max(0, 0.85 * (1 - p));
        collarB.position.y = 0.35 + ease * 3.1;
        collarB.scale.setScalar(0.75 + ease * 1.15);
        collarMatB.opacity = Math.max(0, 0.82 * (1 - p * 1.1));
      });
      return;
    }

    if (style === 'kinetic_reflector') {
      // Geometric octagonal aegis shatter: double refractive ring + 8 razor-sharp crystal splinters
      spawnShockwave(x, z, 0xA78BFA, radius * 0.95, { heavy: false, themed: false });
      const grp = new THREE.Group();
      grp.position.set(x, 0.85, z);
      const hexMat = new THREE.MeshBasicMaterial({ color: 0xC4B5FD, transparent: true, opacity: 0.92, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const hex = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.06, 8), hexMat);
      hex.rotation.x = -Math.PI / 2;
      grp.add(hex);
      const splinters = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const pm = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xDDD6FE : 0xA78BFA, transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false });
        const sp = new THREE.Mesh(new THREE.TetrahedronGeometry(0.28, 0), pm);
        sp.scale.set(0.6, 1.6, 0.25);
        sp.position.set(Math.cos(a) * 0.65, 0.08, Math.sin(a) * 0.65);
        sp.rotation.y = -a + Math.PI / 2;
        grp.add(sp);
        splinters.push({ sp, pm, vx: Math.cos(a) * 10.5, vz: Math.sin(a) * 10.5, vy: 2.8 + (i % 2) * 1.4 });
      }
      spawnSparks(x, 0.85, z, 0xC4B5FD, 14, 4.8, 9.6, { themed: false });
      pushSpecialFx(grp, 0.36, (p, dt) => {
        hex.scale.setScalar(0.75 + p * 2.6);
        hexMat.opacity = Math.max(0, 0.95 * (1 - p));
        splinters.forEach((pn) => {
          pn.sp.position.x += pn.vx * dt;
          pn.sp.position.y += pn.vy * dt;
          pn.sp.position.z += pn.vz * dt;
          pn.sp.rotation.x += dt * 9;
          pn.sp.rotation.z += dt * 7;
          pn.pm.opacity = Math.max(0, 0.94 * (1 - p * 1.25));
        });
      });
      return;
    }

    if (style === 'phantom_decoy') {
      // Tactical dark-slate & muted-emerald smoke-screen plume + brief translucent shimmer slices
      spawnDustPlume(x, z, radius * 0.95, 0x1E293B, false, { themed: false });
      spawnDustPlume(x, z, radius * 0.72, 0x10B981, false, { themed: false });
      spawnSparks(x, 0.75, z, 0x6EE7B7, 12, 4.8, 7.2, { themed: false });
      const grp = new THREE.Group();
      grp.position.set(x, 0.9, z);
      const slices = [];
      for (let i = 0; i < 4; i++) {
        const sm = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x34D399 : 0xA7F3D0, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
        const sl = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.12), sm);
        sl.position.set((Math.random() - 0.5) * 0.6, (i - 1.5) * 0.42, (Math.random() - 0.5) * 0.6);
        sl.rotation.y = (i / 4) * Math.PI;
        grp.add(sl);
        slices.push({ sl, sm });
      }
      pushSpecialFx(grp, 0.34, (p) => {
        slices.forEach(({ sl, sm }, idx) => {
          sl.scale.set(1 + p * 1.6, Math.max(0.15, 1 - p), 1);
          sl.position.x += (idx % 2 === 0 ? 1 : -1) * p * 0.08;
          sm.opacity = Math.max(0, 0.55 * (1 - p * 1.4) * (Math.sin(p * 42 + idx) > -0.2 ? 1 : 0.25));
        });
      });
      return;
    }

    if (style === 'dash_clash') {
      // Sharp metallic impact flash disc + tilted kinetic shear ring + high-speed spark spray
      const grp = new THREE.Group();
      grp.position.set(x, 0.9, z);
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xFFFBEB, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), coreMat);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xFACC15, transparent: true, opacity: 0.95, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.62, 16), ringMat);
      ring.rotation.x = Math.PI * 0.28;
      ring.rotation.y = Math.PI * 0.18;
      grp.add(core, ring);
      spawnSparks(x, 0.9, z, 0xFDE047, 18, 3.6, 13.5, { themed: false });
      pushSpecialFx(grp, 0.22, (p) => {
        core.scale.setScalar(0.7 + p * 1.6);
        coreMat.opacity = Math.max(0, 1 - p * 2.2);
        ring.scale.setScalar(0.65 + p * 2.8);
        ringMat.opacity = Math.max(0, 1 - p);
      });
    }
  }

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
      polygonOffsetUnits: -4,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilFail: THREE.KeepStencilOp,
      stencilZFail: THREE.KeepStencilOp,
      stencilZPass: THREE.KeepStencilOp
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
      grp.userData.abyssMotes = [];
      const holeR = radius * 0.94;

      // 1) Stencil mask disc cuts cleanly through ringObjs & central piers (renderOrder = 1)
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

      // 2) OPEN-BOTTOM fractured slab thickness inner wall (NO lowerWall or bottomCap — reveals real envGroup abyss below!)
      const upperGeo = new THREE.CylinderGeometry(holeR, holeR, 1.05, 16, 1, true);
      const upperMat = new THREE.MeshStandardMaterial({
        color: pal.pitWall,
        emissive: new THREE.Color(pal.fissureGlow),
        emissiveIntensity: currentTheme === 'sunset' ? 0.32 : 0.14,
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

      // 3) Theme-matched animated abyss motes inside the open shaft (water mist, fire embers, circuits, gold dust, neon streaks)
      const moteConfigs = {
        forest: { count: 7, colors: [0xCCFBF1, 0x22D3EE], speed: 1.6, tall: false, ringCol: 0x2DD4BF, ringY: -1.1 },
        sunset: { count: 9, colors: [0xF97316, 0xFEF08A], speed: 2.8, tall: true,  ringCol: 0xFB923C, ringY: -1.05 },
        slate:  { count: 7, colors: [0x22D3EE, 0xFF5733], speed: 2.1, tall: false, ringCol: 0x22D3EE, ringY: -1.0 },
        office: { count: 6, colors: [0xFDE68A, 0xFBBF24], speed: 1.2, tall: false, ringCol: 0xFBBF24, ringY: -1.0 },
        city:   { count: 7, colors: [0xE879F9, 0x22D3EE], speed: 2.4, tall: true,  ringCol: 0xE879F9, ringY: -1.0 }
      };
      const mc = moteConfigs[currentTheme] || moteConfigs.slate;

      const abyssRingGeo = new THREE.RingGeometry(holeR * 0.72, holeR * 0.96, 16);
      abyssRingGeo.rotateX(-Math.PI / 2);
      const abyssRingMat = new THREE.MeshBasicMaterial({
        color: mc.ringCol,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.EqualStencilFunc,
        stencilFail: THREE.KeepStencilOp,
        stencilZFail: THREE.KeepStencilOp,
        stencilZPass: THREE.KeepStencilOp
      });
      const abyssRing = new THREE.Mesh(abyssRingGeo, abyssRingMat);
      abyssRing.position.y = mc.ringY;
      abyssRing.renderOrder = 3;
      grp.add(abyssRing);
      grp.userData.abyssRing = abyssRing;

      for (let i = 0; i < mc.count; i++) {
        const a = (i / mc.count) * Math.PI * 2 + Math.random() * 0.4;
        const rM = holeR * (0.28 + Math.random() * 0.56);
        const geoM = mc.tall
          ? new THREE.BoxGeometry(0.18, 0.52, 0.18)
          : new THREE.BoxGeometry(0.24, 0.24, 0.24);
        const matM = new THREE.MeshBasicMaterial({
          color: mc.colors[i % mc.colors.length],
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          stencilWrite: true,
          stencilRef: 1,
          stencilFunc: THREE.EqualStencilFunc,
          stencilFail: THREE.KeepStencilOp,
          stencilZFail: THREE.KeepStencilOp,
          stencilZPass: THREE.KeepStencilOp
        });
        const m = new THREE.Mesh(geoM, matM);
        const baseY = -2.8 - Math.random() * 1.4;
        m.position.set(Math.cos(a) * rM, baseY, Math.sin(a) * rM);
        m.renderOrder = 3;
        grp.add(m);
        grp.userData.abyssMotes.push({
          mesh: m,
          mat: matM,
          baseX: Math.cos(a) * rM,
          baseZ: Math.sin(a) * rM,
          phase: Math.random() * Math.PI * 2,
          spd: mc.speed * (0.75 + Math.random() * 0.55)
        });
      }

      // 4) 12 jagged fractured low-poly rim chunks + glowing fissure skirt around the opening
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + (Math.random() - 0.5) * 0.18;
        const rw = 0.42 + Math.random() * 0.48;
        const rh = 0.14 + Math.random() * 0.16;
        const rd = 0.28 + Math.random() * 0.24;
        const shard = new THREE.Mesh(
          new THREE.BoxGeometry(rw, rh, rd),
          new THREE.MeshStandardMaterial({
            color: i % 2 === 0 ? pal.pitRim : pal.pitWall,
            roughness: 0.82,
            flatShading: true
          })
        );
        const sr = holeR + 0.08 + Math.random() * 0.12;
        shard.position.set(Math.cos(a) * sr, 0.085 + rh * 0.18, Math.sin(a) * sr);
        shard.rotation.set((Math.random() - 0.5) * 0.28, -a + Math.PI / 2, (Math.random() - 0.5) * 0.22);
        shard.renderOrder = 4;
        grp.add(shard);
      }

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

    if (kind === 'pinball_pad') {
      const grp = new THREE.Group();
      grp.userData.isSpringPad = true;

      // Subtle glowing base ring on floor
      const floorRing = new THREE.Mesh(
        new THREE.RingGeometry(radius * 0.86, radius * 1.08, 16),
        new THREE.MeshBasicMaterial({ color: 0x4ADE80, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
      );
      floorRing.rotation.x = -Math.PI / 2;
      floorRing.position.y = 0.090;
      floorRing.renderOrder = 4;
      grp.add(floorRing);

      // Heavy octagonal metallic base + 4 bolts
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.86, radius * 0.94, 0.18, 8),
        new THREE.MeshStandardMaterial({ color: 0x1E293B, roughness: 0.48, metalness: 0.55, flatShading: true })
      );
      base.rotation.y = Math.PI / 8;
      base.position.y = 0.16;
      base.castShadow = true;
      grp.add(base);
      const boltMat = new THREE.MeshStandardMaterial({ color: 0x94A3B8, roughness: 0.35, metalness: 0.65 });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.18), boltMat);
        bolt.position.set(Math.cos(a) * radius * 0.78, 0.25, Math.sin(a) * radius * 0.78);
        grp.add(bolt);
      }

      // Glowing spring piston column + 2 stacked neon coiled spring rings
      const piston = new THREE.Group();
      piston.position.y = 0.22;
      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.28, radius * 0.28, 0.44, 8),
        new THREE.MeshStandardMaterial({ color: 0xFACC15, emissive: 0xCA8A04, emissiveIntensity: 0.65, flatShading: true })
      );
      shaft.position.y = 0.22;
      const coil1 = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.46, 0.085, 6, 14),
        new THREE.MeshBasicMaterial({ color: 0xFACC15 })
      );
      coil1.rotation.x = Math.PI / 2;
      coil1.position.y = 0.12;
      const coil2 = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.42, 0.075, 6, 14),
        new THREE.MeshBasicMaterial({ color: 0x4ADE80 })
      );
      coil2.rotation.x = Math.PI / 2;
      coil2.position.y = 0.28;
      piston.add(shaft, coil1, coil2);
      grp.add(piston);

      // Raised cushioned octagonal emerald bumper cap + crisp 3D gold star emblem
      const cap = new THREE.Group();
      cap.position.y = 0.56;
      const cushion = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.70, radius * 0.78, 0.22, 8),
        new THREE.MeshStandardMaterial({ color: 0x4ADE80, emissive: 0x16A34A, emissiveIntensity: 0.65, roughness: 0.35, flatShading: true })
      );
      cushion.rotation.y = Math.PI / 8;
      cushion.castShadow = true;
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.73, 0.06, 6, 8),
        new THREE.MeshBasicMaterial({ color: 0xFEF08A })
      );
      rim.rotation.x = Math.PI / 2;
      rim.rotation.z = Math.PI / 8;
      rim.position.y = 0.06;
      const starMat = new THREE.MeshBasicMaterial({ color: 0xFEF08A });
      const st1 = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.90, 0.09, radius * 0.24), starMat);
      st1.position.y = 0.13;
      const st2 = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.24, 0.09, radius * 0.90), starMat);
      st2.position.y = 0.13;
      const stCenter = new THREE.Mesh(new THREE.OctahedronGeometry(radius * 0.20, 0), new THREE.MeshBasicMaterial({ color: 0xFFFBEB }));
      stCenter.position.y = 0.18;
      cap.add(cushion, rim, st1, st2, stCenter);
      grp.add(cap);

      grp.userData.piston = piston;
      grp.userData.cap = cap;
      grp.userData.floorRing = floorRing;
      return grp;
    }

    if (kind === 'ice_streak') {
      const len = Math.max(0.9, radius);
      const grp = new THREE.Group();
      grp.userData.isIceStreak = true;
      const slabMat = new THREE.MeshStandardMaterial({
        color: 0xBAE6FD,
        emissive: 0x0284C7,
        emissiveIntensity: 0.42,
        roughness: 0.10,
        metalness: 0.25,
        transparent: true,
        opacity: 0.86,
        flatShading: true
      });
      const slab = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.085, len), slabMat);
      slab.position.y = 0.088;
      slab.renderOrder = 3;
      grp.add(slab);

      const glazeMat = new THREE.MeshBasicMaterial({
        color: 0xE0F2FE,
        transparent: true,
        opacity: 0.72,
        depthWrite: false
      });
      const gL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, len * 0.98), glazeMat);
      gL.position.set(-0.28, 0.138, 0);
      gL.renderOrder = 4;
      const gR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, len * 0.98), glazeMat);
      gR.position.set(0.28, 0.138, 0);
      gR.renderOrder = 4;
      grp.add(gL, gR);

      const shardMat = new THREE.MeshStandardMaterial({
        color: 0xE0F2FE,
        emissive: 0x38BDF8,
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.92,
        flatShading: true
      });
      [-0.68, 0.68].forEach((sx, idx) => {
        const c = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.28, 4), shardMat);
        c.position.set(sx, 0.16, idx === 0 ? -len * 0.2 : len * 0.2);
        c.rotation.set(0, idx * 1.1, idx === 0 ? 0.35 : -0.35);
        c.renderOrder = 4;
        grp.add(c);
      });

      grp.userData.fadeMats = [slabMat, glazeMat, shardMat];
      return grp;
    }

    if (kind === 'ice_patch') {
      const grp = new THREE.Group();
      grp.userData.isIcePatch = true;

      // Glazed faceted octagonal translucent ice slab
      const slab = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.95, radius * 1.03, 0.11, 8),
        new THREE.MeshStandardMaterial({
          color: 0xBAE6FD,
          emissive: 0x0284C7,
          emissiveIntensity: 0.36,
          roughness: 0.12,
          metalness: 0.25,
          transparent: true,
          opacity: 0.84,
          flatShading: true
        })
      );
      slab.rotation.y = Math.PI / 8;
      slab.position.y = 0.085;
      slab.renderOrder = 3;
      grp.add(slab);

      const sheen = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.62, radius * 0.72, 0.04, 8),
        new THREE.MeshBasicMaterial({ color: 0xE0F2FE, transparent: true, opacity: 0.58, depthWrite: false })
      );
      sheen.rotation.y = Math.PI / 8;
      sheen.position.y = 0.145;
      sheen.renderOrder = 4;
      grp.add(sheen);

      // 8 jagged tilted frost crystal shards around the slab edge
      const shardMat = new THREE.MeshStandardMaterial({
        color: 0xE0F2FE,
        emissive: 0x38BDF8,
        emissiveIntensity: 0.55,
        transparent: true,
        opacity: 0.92,
        flatShading: true
      });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.15;
        const h = 0.28 + (i % 3) * 0.12;
        const crystal = new THREE.Mesh(new THREE.ConeGeometry(0.16, h, 4), shardMat);
        crystal.position.set(Math.cos(a) * radius * 0.90, 0.10 + h * 0.35, Math.sin(a) * radius * 0.90);
        crystal.rotation.set(Math.sin(a) * 0.42, a, -Math.cos(a) * 0.42);
        crystal.renderOrder = 4;
        grp.add(crystal);
      }

      return grp;
    }

    if (kind === 'gravity_well') {
      const grp = new THREE.Group();
      grp.userData.isGravityWell = true;

      // Ground suction swirl ring showing exact pull radius
      const pullMat = new THREE.ShaderMaterial({
        vertexShader: SHOCKWAVE_VERT,
        fragmentShader: RETICLE_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color(0x818CF8) },
          uTime: { value: 0 },
          uPulse: { value: 0.92 }
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      });
      const pullRing = new THREE.Mesh(quadGeo, pullMat);
      pullRing.rotation.x = -Math.PI / 2;
      pullRing.scale.set(radius * 2.0, radius * 2.0, 1);
      pullRing.position.y = 0.088;
      pullRing.renderOrder = 4;
      grp.add(pullRing);

      // Dark floating event-horizon core + glowing additive halo shell
      const coreGrp = new THREE.Group();
      coreGrp.position.y = 0.95;
      const horizon = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.56, 1),
        new THREE.MeshBasicMaterial({ color: 0x05020D })
      );
      const halo = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.76, 1),
        new THREE.MeshBasicMaterial({
          color: 0x818CF8,
          transparent: true,
          opacity: 0.38,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      coreGrp.add(horizon, halo);
      grp.add(coreGrp);

      // 2 tilted counter-rotating accretion rings
      const ringA = new THREE.Mesh(
        new THREE.TorusGeometry(1.22, 0.075, 6, 20),
        new THREE.MeshBasicMaterial({ color: 0xA855F7 })
      );
      ringA.position.y = 0.95;
      ringA.rotation.x = Math.PI * 0.38;
      const ringB = new THREE.Mesh(
        new THREE.TorusGeometry(1.75, 0.055, 6, 20),
        new THREE.MeshBasicMaterial({ color: 0x38BDF8 })
      );
      ringB.position.y = 0.95;
      ringB.rotation.x = -Math.PI * 0.32;
      ringB.rotation.y = Math.PI * 0.25;
      grp.add(ringA, ringB);

      // 8 orbiting voxel debris shards that spiral inward toward the horizon
      const shards = [];
      const shardGeo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
      for (let i = 0; i < 8; i++) {
        const sMesh = new THREE.Mesh(
          shardGeo,
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xC4B5FD : 0x67E8F9 })
        );
        grp.add(sMesh);
        shards.push({
          mesh: sMesh,
          ang: (i / 8) * Math.PI * 2,
          startR: radius * (0.58 + (i % 3) * 0.14),
          yOff: ((i % 3) - 1) * 0.35
        });
      }

      grp.userData.pullMat = pullMat;
      grp.userData.core = coreGrp;
      grp.userData.ringA = ringA;
      grp.userData.ringB = ringB;
      grp.userData.shards = shards;
      return grp;
    }

    const mat = new THREE.ShaderMaterial({
      vertexShader: SHOCKWAVE_VERT,
      fragmentShader: RETICLE_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uTime: { value: 0 },
        uPulse: { value: 0.55 }
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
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

    for (let i = activeSpecialFx.length - 1; i >= 0; i--) {
      const fx = activeSpecialFx[i];
      fx.age += dt;
      if (fx.age >= fx.dur) {
        vfxGroup.remove(fx.grp);
        disposeObject(fx.grp);
        activeSpecialFx.splice(i, 1);
      } else {
        fx.updateFn(fx.age / fx.dur, dt);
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
    while (activeSpecialFx.length) {
      const fx = activeSpecialFx.pop();
      vfxGroup.remove(fx.grp);
      disposeObject(fx.grp);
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

  let trailPhase = 0;
  // Unique per-weapon projectile trails (replaces shared boss fire trail)
  function spawnProjectileTrail(kind, x, z, vx, vz, yPos = 0.72) {
    if (activeSpecialFx.length > 90) return;
    trailPhase += 0.55;
    const sp = Math.hypot(vx, vz) || 1;
    const nx = vx / sp, nz = vz / sp;
    const px = -nz, pz = nx;
    const yaw = Math.atan2(nx, nz);

    if (kind === 'rocket_launcher') {
      // Thick fiery orange-red exhaust plume + rising dark smoke + hot ember spark
      const grp = new THREE.Group();
      grp.position.set(x - nx * 0.45, Math.max(0.68, yPos - 0.02), z - nz * 0.45);
      const flameMat = new THREE.MeshBasicMaterial({
        color: Math.random() < 0.5 ? 0xFF5D3D : 0xFB923C,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const flame = new THREE.Mesh(sparkGeo, flameMat);
      flame.scale.set(2.4, 2.2, 2.2);
      const smokeMat = new THREE.MeshBasicMaterial({
        color: 0x334155,
        transparent: true,
        opacity: 0.62,
        depthWrite: false
      });
      const smoke = new THREE.Mesh(debrisGeo, smokeMat);
      smoke.scale.set(1.6, 1.5, 1.6);
      smoke.position.set((Math.random() - 0.5) * 0.22, 0.06, (Math.random() - 0.5) * 0.22);
      grp.add(flame, smoke);
      spawnSparks(x - nx * 0.4, Math.max(0.68, yPos - 0.02), z - nz * 0.4, 0xFDE047, 1, 1.2, 1.8, { themed: false });
      pushSpecialFx(grp, 0.36, (p) => {
        flame.scale.setScalar(2.2 * Math.max(0.1, 1 - p * 2.2));
        flameMat.opacity = Math.max(0, 0.92 * (1 - p * 2.4));
        smoke.position.y += 0.025;
        smoke.scale.setScalar(1.5 + p * 2.6);
        smoke.rotation.y += 0.08;
        smokeMat.opacity = Math.max(0, 0.62 * (1 - p));
      });
      return;
    }

    if (kind === 'knockback_pistol') {
      // Crisp, thin high-speed gold/white-hot kinetic tracer streak (NO fire or smoke)
      const grp = new THREE.Group();
      grp.position.set(x - nx * 0.35, yPos, z - nz * 0.35);
      grp.rotation.y = yaw;
      const mat = new THREE.MeshBasicMaterial({
        color: Math.random() < 0.45 ? 0xFFFFFF : 0xFEF08A,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const streak = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.15), mat);
      grp.add(streak);
      pushSpecialFx(grp, 0.14, (p) => {
        streak.scale.set(Math.max(0.15, 1 - p * 0.85), Math.max(0.15, 1 - p * 0.85), 1.0 + p * 0.35);
        mat.opacity = Math.max(0, 0.95 * (1 - p));
      });
      return;
    }

    if (kind === 'lasso_swap') {
      // Glowing neon-pink/magenta twisting helical plasma tether + phase sparks
      const grp = new THREE.Group();
      const sway = Math.sin(trailPhase * 2.3) * 0.28;
      const vert = Math.cos(trailPhase * 2.3) * 0.14;
      grp.position.set(x - nx * 0.25 + px * sway, yPos + vert, z - nz * 0.25 + pz * sway);
      grp.rotation.y = yaw;
      const m1 = new THREE.MeshBasicMaterial({
        color: 0xF472B6,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const orb1 = new THREE.Mesh(sparkGeo, m1);
      orb1.scale.set(1.5, 1.5, 2.4);
      const m2 = new THREE.MeshBasicMaterial({
        color: 0xE879F9,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const orb2 = new THREE.Mesh(sparkGeo, m2);
      orb2.scale.set(1.1, 1.1, 1.8);
      orb2.position.set(-sway * 2.0, -vert * 1.8, 0);
      grp.add(orb1, orb2);
      pushSpecialFx(grp, 0.24, (p) => {
        const sc = Math.max(0.1, 1 - p);
        orb1.scale.set(1.5 * sc, 1.5 * sc, 2.4 * sc);
        orb2.scale.set(1.1 * sc, 1.1 * sc, 1.8 * sc);
        m1.opacity = Math.max(0, 0.92 * (1 - p));
        m2.opacity = Math.max(0, 0.85 * (1 - p));
      });
      return;
    }

    if (kind === 'reflect_bolt') {
      // Sleek violet-white absorbed kinetic discharge streak
      const grp = new THREE.Group();
      grp.position.set(x - nx * 0.30, yPos, z - nz * 0.30);
      grp.rotation.y = yaw;
      const mat = new THREE.MeshBasicMaterial({
        color: Math.random() < 0.4 ? 0xF5F3FF : 0xA78BFA,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const streak = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.25), mat);
      grp.add(streak);
      if (Math.random() < 0.45) {
        spawnSparks(x - nx * 0.25, 0.72, z - nz * 0.25, 0xC4B5FD, 1, 1.0, 1.8, { themed: false });
      }
      pushSpecialFx(grp, 0.16, (p) => {
        const sc = Math.max(0.15, 1 - p * 0.8);
        streak.scale.set(sc, sc, 1.0 + p * 0.4);
        mat.opacity = Math.max(0, 0.94 * (1 - p));
      });
    }
  }

  function spawnSignatureStamp(x, z, styleId, colorHex = 0xF97316) {
    const grp = new THREE.Group();
    grp.position.set(x, 0.11, z);
    grp.renderOrder = 5;

    const ringGeo = new THREE.RingGeometry(0.68, 0.95, 8);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    grp.add(ring);

    const barMat = new THREE.MeshBasicMaterial({
      color: styleId === 'stamp_violet' ? 0xE879F9 : styleId === 'stamp_gold' ? 0xFEF08A : 0xF8FAFC,
      transparent: true,
      opacity: 0.88,
      depthWrite: false
    });
    const crossA = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.04, 0.16), barMat);
    const crossB = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 1.45), barMat);
    crossA.rotation.y = Math.PI / 4;
    crossB.rotation.y = Math.PI / 4;
    grp.add(crossA, crossB);

    spawnSparks(x, 0.35, z, colorHex, 10, 2.2, 5.4, { themed: false });
    pushSpecialFx(grp, 3.0, (p) => {
      const pop = p < 0.09 ? 0.55 + (p / 0.09) * 0.65 : 1.2 - Math.min(0.2, (p - 0.09) * 0.25);
      grp.scale.setScalar(pop);
      const fade = p > 0.6 ? Math.max(0, 1 - (p - 0.6) / 0.4) : 1.0;
      ringMat.opacity = 0.92 * fade;
      barMat.opacity = 0.88 * fade;
      ring.rotation.y += 0.008;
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
    spawnImpactEffect,
    spawnOverclockRibbon,
    spawnProjectileTrail,
    spawnSignatureStamp,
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

export function buildVoxelCrown(THREE, variant = 'crown_gold') {
  const grp = new THREE.Group();
  const palettes = {
    crown_gold: { base: 0xFACC15, emissive: 0xF59E0B, gem: 0xFFFBEB, halo: 0xFDE047, mote: 0xFEF08A },
    crown_emerald: { base: 0x34D399, emissive: 0x10B981, gem: 0xECFDF5, halo: 0x6EE7B7, mote: 0xA7F3D0 },
    crown_neon: { base: 0xE879F9, emissive: 0xD946EF, gem: 0x22D3EE, halo: 0xF0ABFC, mote: 0x67E8F9 },
    crown_obsidian: { base: 0x312E81, emissive: 0x06B6D4, gem: 0x67E8F9, halo: 0x22D3EE, mote: 0xA5F3FC }
  };
  const pal = palettes[variant] || palettes.crown_gold;
  const bandMat = new THREE.MeshStandardMaterial({
    color: pal.base,
    emissive: pal.emissive,
    emissiveIntensity: 0.85,
    roughness: 0.2,
    metalness: 0.65,
    flatShading: true
  });
  const gemMat = new THREE.MeshBasicMaterial({ color: pal.gem });
  const glowCoreMat = new THREE.MeshBasicMaterial({
    color: pal.halo,
    transparent: true,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  // Tapered 4-sided royal band (hollow look with glowing inner core)
  const bandParts = [
    [0, 0, 0.36, 0.84, 0.18, 0.12],
    [0, 0, -0.36, 0.84, 0.18, 0.12],
    [0.36, 0, 0, 0.12, 0.18, 0.64],
    [-0.36, 0, 0, 0.12, 0.18, 0.64]
  ];
  bandParts.forEach(([x, y, z, w, h, d]) => {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bandMat);
    seg.position.set(x, y, z);
    grp.add(seg);
  });

  // Glowing inner energy core
  const innerCore = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.56), glowCoreMat);
  innerCore.position.y = 0.04;
  grp.add(innerCore);

  // Stepped angled crown peaks (4 tall corner peaks + 4 central peaks)
  const tallGeo = new THREE.BoxGeometry(0.18, 0.34, 0.18);
  const tipGeo = new THREE.BoxGeometry(0.12, 0.14, 0.12);
  const corners = [
    [-0.33, 0.24, -0.33, -0.14, 0.14],
    [0.33, 0.24, -0.33, -0.14, -0.14],
    [-0.33, 0.24, 0.33, 0.14, 0.14],
    [0.33, 0.24, 0.33, 0.14, -0.14]
  ];
  corners.forEach(([sx, sy, sz, rx, rz]) => {
    const sp = new THREE.Mesh(tallGeo, bandMat);
    sp.position.set(sx, sy, sz);
    sp.rotation.set(rx, 0, rz);
    grp.add(sp);
    const tip = new THREE.Mesh(tipGeo, gemMat);
    tip.position.set(sx * 1.08, sy + 0.21, sz * 1.08);
    grp.add(tip);
  });

  const midGeo = new THREE.BoxGeometry(0.20, 0.26, 0.14);
  const mids = [
    [0, 0.20, 0.37, 0.12, 0],
    [0, 0.20, -0.37, -0.12, 0],
    [0.37, 0.20, 0, 0, -0.12],
    [-0.37, 0.20, 0, 0, 0.12]
  ];
  mids.forEach(([sx, sy, sz, rx, rz], idx) => {
    const sp = new THREE.Mesh(midGeo, bandMat);
    sp.position.set(sx, sy, sz);
    if (idx >= 2) sp.rotation.y = Math.PI / 2;
    sp.rotation.x += rx;
    sp.rotation.z += rz;
    grp.add(sp);
  });

  // Faceted front/back/side crown gems
  const gemGeo = new THREE.OctahedronGeometry(0.11, 0);
  [[0, 0.02, 0.44], [0, 0.02, -0.44], [0.44, 0.02, 0], [-0.44, 0.02, 0]].forEach(([gx, gy, gz]) => {
    const g = new THREE.Mesh(gemGeo, gemMat);
    g.position.set(gx, gy, gz);
    grp.add(g);
  });

  // Subtle additive halo ring floating beneath the crown
  const haloGeo = new THREE.RingGeometry(0.46, 0.72, 16);
  haloGeo.rotateX(-Math.PI / 2);
  const haloMat = new THREE.MeshBasicMaterial({
    color: pal.halo,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.y = -0.16;
  grp.add(halo);

  // Soft outer rim glow torus around the crown
  const rimGeo = new THREE.TorusGeometry(0.62, 0.035, 6, 16);
  rimGeo.rotateX(Math.PI / 2);
  const rimMat = new THREE.MeshBasicMaterial({
    color: pal.halo,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.position.y = -0.10;
  grp.add(rim);

  // 4 rising/orbiting voxel sparkle motes
  const moteGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
  const motes = [];
  for (let i = 0; i < 4; i++) {
    const mMat = new THREE.MeshBasicMaterial({
      color: pal.mote,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const m = new THREE.Mesh(moteGeo, mMat);
    grp.add(m);
    motes.push({ mesh: m, mat: mMat, phase: (i / 4) * Math.PI * 2 });
  }

  grp.userData.halo = halo;
  grp.userData.haloMat = haloMat;
  grp.userData.rim = rim;
  grp.userData.innerCore = innerCore;
  grp.userData.motes = motes;
  return grp;
}

export function buildBountyRing(THREE) {
  const grp = new THREE.Group();
  const outerGeo = new THREE.TorusGeometry(0.68, 0.075, 6, 8);
  outerGeo.rotateX(Math.PI / 2);
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0xFACC15,
    transparent: true,
    opacity: 0.94
  });
  const outer = new THREE.Mesh(outerGeo, outerMat);
  grp.add(outer);

  const innerGeo = new THREE.OctahedronGeometry(0.18, 0);
  const innerMat = new THREE.MeshBasicMaterial({ color: 0xF97316 });
  const gem = new THREE.Mesh(innerGeo, innerMat);
  gem.position.y = 0.28;
  grp.add(gem);
  grp.userData.gem = gem;
  grp.userData.outer = outer;
  return grp;
}

export function applyMasteryFinish(THREE, rootObj, tier) {
  if (!rootObj || !tier || tier === 'none') return;
  const presets = {
    bronze: { tint: 0xD97706, emissive: 0x92400E, ei: 0.18, metalness: 0.55 },
    silver: { tint: 0xE2E8F0, emissive: 0x64748B, ei: 0.20, metalness: 0.72 },
    gold: { tint: 0xFACC15, emissive: 0xB45309, ei: 0.32, metalness: 0.78 },
    obsidian: { tint: 0x1E1B4B, emissive: 0x22D3EE, ei: 0.52, metalness: 0.84 }
  };
  const cfg = presets[tier];
  if (!cfg) return;
  rootObj.traverse((node) => {
    if (node.isMesh && node.material && node.material.isMeshStandardMaterial) {
      node.material = node.material.clone();
      node.material.color.lerp(new THREE.Color(cfg.tint), 0.38);
      node.material.emissive.setHex(cfg.emissive);
      node.material.emissiveIntensity = Math.max(node.material.emissiveIntensity || 0, cfg.ei);
      node.material.metalness = Math.max(node.material.metalness || 0, cfg.metalness);
    }
  });
}

export function createChronoAnchorVisual(THREE) {
  const grp = new THREE.Group();
  const obsMat = new THREE.MeshStandardMaterial({ color: 0x1E293B, roughness: 0.48, metalness: 0.62, flatShading: true });
  const slateMat = new THREE.MeshStandardMaterial({ color: 0x0F172A, roughness: 0.62, metalness: 0.35, flatShading: true });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xD4A24C, roughness: 0.34, metalness: 0.72, flatShading: true });
  const cyanGlowMat = new THREE.MeshBasicMaterial({ color: 0x38BDF8 });
  const cyanBrightMat = new THREE.MeshBasicMaterial({ color: 0xE0F2FE });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x7DD3FC,
    emissive: 0x0EA5E9,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.38,
    roughness: 0.12,
    flatShading: true
  });
  const sandMat = new THREE.MeshBasicMaterial({ color: 0xE0F2FE });

  // ── Compass Dial Base (y = 0.08..0.24) ──
  const outerBase = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.42, 0.16, 16), obsMat);
  outerBase.position.y = 0.08;
  const innerFace = new THREE.Mesh(new THREE.CylinderGeometry(1.06, 1.06, 0.18, 16), slateMat);
  innerFace.position.y = 0.09;
  const faceGlowRing = new THREE.Mesh(new THREE.TorusGeometry(0.96, 0.04, 6, 20), cyanGlowMat);
  faceGlowRing.rotation.x = Math.PI / 2;
  faceGlowRing.position.y = 0.19;
  grp.add(outerBase, innerFace, faceGlowRing);

  // 8 brass corner lugs around the dial rim (4 cardinal lugs glow cyan)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const lug = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.24), brassMat);
    lug.position.set(Math.cos(a) * 1.32, 0.12, Math.sin(a) * 1.32);
    lug.rotation.y = -a + Math.PI / 2;
    grp.add(lug);
    if (i % 2 === 0) {
      const rune = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.28), cyanGlowMat);
      rune.position.copy(lug.position);
      rune.rotation.y = lug.rotation.y;
      grp.add(rune);
    }
  }
  // 12 cyan glowing voxel tick bars
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const isCard = i % 3 === 0;
    const tick = new THREE.Mesh(
      new THREE.BoxGeometry(isCard ? 0.09 : 0.05, 0.04, isCard ? 0.24 : 0.14),
      isCard ? cyanBrightMat : cyanGlowMat
    );
    tick.position.set(Math.sin(a) * 0.80, 0.19, Math.cos(a) * 0.80);
    tick.rotation.y = a;
    grp.add(tick);
  }
  // Two rotating pixel clock hands
  const hourHand = new THREE.Group();
  hourHand.position.y = 0.22;
  const hhBar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.56), cyanGlowMat);
  hhBar.position.z = 0.26;
  hourHand.add(hhBar);

  const minHand = new THREE.Group();
  minHand.position.y = 0.25;
  const mhBar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.84), cyanBrightMat);
  mhBar.position.z = 0.40;
  minHand.add(mhBar);

  const centerPin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.10, 0.18), brassMat);
  centerPin.position.y = 0.22;
  grp.add(hourHand, minHand, centerPin);

  // ── Hovering Voxel Hourglass Rig ──
  const hourglassGrp = new THREE.Group();
  hourglassGrp.position.y = 1.62;
  const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.60, 0.52, 0.16, 8), brassMat);
  capTop.position.y = 0.84;
  const capTopObs = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.18, 8), obsMat);
  capTopObs.position.y = 0.90;
  const capBot = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.60, 0.16, 8), brassMat);
  capBot.position.y = -0.84;
  const capBotObs = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.18, 8), obsMat);
  capBotObs.position.y = -0.90;
  hourglassGrp.add(capTop, capTopObs, capBot, capBotObs);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.62, 0.12), obsMat);
    strut.position.set(Math.cos(a) * 0.48, 0, Math.sin(a) * 0.48);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), cyanGlowMat);
    band.position.set(Math.cos(a) * 0.48, 0, Math.sin(a) * 0.48);
    hourglassGrp.add(strut, band);
  }
  const topBulb = new THREE.Mesh(new THREE.CylinderGeometry(0.40, 0.08, 0.72, 8), glassMat);
  topBulb.position.y = 0.39;
  const botBulb = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.40, 0.72, 8), glassMat);
  botBulb.position.y = -0.39;
  const topSand = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.05, 0.42, 8), sandMat);
  topSand.position.y = 0.25;
  const botSand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.34, 0.40, 8), sandMat);
  botSand.position.y = -0.54;
  hourglassGrp.add(topBulb, botBulb, topSand, botSand);

  const sandMotes = [];
  for (let si = 0; si < 10; si++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), sandMat);
    m.position.set((Math.random() - 0.5) * 0.08, -0.05 - si * 0.05, (Math.random() - 0.5) * 0.08);
    hourglassGrp.add(m);
    sandMotes.push({ mesh: m, phase: si * 0.31 });
  }
  grp.add(hourglassGrp);

  // Two pulsing concentric time-ripple rings around waist
  const ripples = [];
  for (let ri = 0; ri < 2; ri++) {
    const rMat = new THREE.MeshBasicMaterial({
      color: 0x38BDF8,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const rm = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.032, 6, 20), rMat);
    rm.rotation.x = Math.PI / 2;
    rm.position.y = 1.62;
    grp.add(rm);
    ripples.push({ mesh: rm, mat: rMat, phase: ri * 0.5 });
  }

  grp.userData = { hourHand, minHand, hourglassGrp, topSand, botSand, sandMotes, ripples };
  return grp;
}

export function createTectonicWallVisual(THREE) {
  const grp = new THREE.Group();
  const basaltDark = new THREE.MeshStandardMaterial({ color: 0x2F2D2B, roughness: 0.86, metalness: 0.12, flatShading: true });
  const basaltMid = new THREE.MeshStandardMaterial({ color: 0x4A4540, roughness: 0.80, metalness: 0.14, flatShading: true });
  const basaltLight = new THREE.MeshStandardMaterial({ color: 0x625B54, roughness: 0.76, metalness: 0.10, flatShading: true });
  const crackMats = [
    new THREE.MeshBasicMaterial({ color: 0xFB923C }),
    new THREE.MeshBasicMaterial({ color: 0xFDE047 })
  ];

  // Procedural glowing Voronoi-style amber barrier web texture
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 256;
  bCanvas.height = 192;
  const ctx = bCanvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(249, 115, 22, 0.22)';
    ctx.fillRect(0, 0, 256, 192);
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.78)';
    ctx.lineWidth = 3;
    const pts = [
      [0, 0], [64, 18], [128, 6], [192, 22], [256, 0],
      [14, 62], [82, 58], [148, 72], [218, 56], [256, 68],
      [0, 128], [68, 122], [134, 136], [202, 120], [256, 132],
      [0, 192], [72, 178], [140, 192], [204, 180], [256, 192]
    ];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const a = pts[r * 5 + c];
        const b = pts[r * 5 + c + 1];
        const d = pts[(r + 1) * 5 + c];
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.lineTo(pts[(r + 1) * 5 + c + 1][0], pts[(r + 1) * 5 + c + 1][1]);
        ctx.lineTo(d[0], d[1]);
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.95)';
    ctx.lineWidth = 10;
    ctx.strokeRect(4, 4, 248, 184);
  }
  const barrierTex = new THREE.CanvasTexture(bCanvas);
  const barrierMat = new THREE.MeshBasicMaterial({
    map: barrierTex,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  // Central monolith wall (~5.4 wide × 3.25 tall)
  const core = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.72, 0.78), basaltMid);
  core.position.y = 1.36;
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.34, 1.08), basaltDark);
  plinth.position.y = 0.17;
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.28, 0.96), basaltLight);
  lintel.position.y = 2.76;
  grp.add(core, plinth, lintel);

  // 6 jagged crenellated crest teeth along the top ridge
  for (let i = 0; i < 6; i++) {
    const toothH = 0.32 + (i % 2) * 0.18;
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.46, toothH, 0.84), basaltLight);
    tooth.position.set(-1.65 + i * 0.66, 2.90 + toothH * 0.5, 0);
    tooth.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.06;
    grp.add(tooth);
  }

  // Front & back glowing amber barrier brace
  const barrierFront = new THREE.Mesh(new THREE.PlaneGeometry(4.15, 2.38), barrierMat);
  barrierFront.position.set(0, 1.48, 0.42);
  const barrierBack = new THREE.Mesh(new THREE.PlaneGeometry(4.15, 2.38), barrierMat);
  barrierBack.position.set(0, 1.48, -0.42);
  grp.add(barrierFront, barrierBack);

  // Heavy flank bastion towers (x = ±2.42) + angled buttress ribs + molten fissure cracks
  [-1, 1].forEach((side) => {
    const tx = side * 2.42;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.96, 3.05, 1.18), basaltMid);
    tower.position.set(tx, 1.52, 0);
    const tPlinth = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.50, 1.48), basaltDark);
    tPlinth.position.set(tx, 0.25, 0);
    const tCrown = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.36, 1.38), basaltLight);
    tCrown.position.set(tx, 3.05, 0);
    // Angled side buttress rib bracing the tower outward
    const buttress = new THREE.Mesh(new THREE.BoxGeometry(0.36, 2.05, 0.68), basaltDark);
    buttress.position.set(tx + side * 0.52, 0.92, 0);
    buttress.rotation.z = side * 0.38;
    // Angled rear buttress brace
    const rearRib = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.95, 0.42), basaltDark);
    rearRib.position.set(tx, 0.88, -0.68);
    rearRib.rotation.x = -0.38;
    // Molten-amber vertical fissure cracks
    const crackV = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.15, 1.24), crackMats[0]);
    crackV.position.set(tx - side * 0.14, 1.52, 0);
    const crackH = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.09, 1.26), crackMats[1]);
    crackH.position.set(tx, 1.65, 0);
    crackH.rotation.z = side * 0.22;
    grp.add(tower, tPlinth, tCrown, buttress, rearRib, crackV, crackH);
  });

  grp.userData = { barrierMat, crackMats, baseY: 0 };
  return grp;
}

export function createVortexOrbVisual(THREE) {
  const grp = new THREE.Group();

  // Faceted obsidian-void singularity prism core with white-violet interior fracture seams
  const coreGrp = new THREE.Group();
  const prismMat = new THREE.MeshStandardMaterial({
    color: 0x0F0B24,
    emissive: 0x3B0764,
    emissiveIntensity: 0.65,
    roughness: 0.22,
    metalness: 0.72,
    flatShading: true
  });
  const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.64, 0), prismMat);
  prism.scale.set(0.84, 1.32, 0.84);
  const seamMat = new THREE.MeshBasicMaterial({ color: 0xF5D0FE });
  const seamA = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.28, 0.92), seamMat);
  seamA.rotation.z = 0.24;
  const seamB = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.10, 0.09), seamMat);
  seamB.rotation.z = -0.35;
  coreGrp.add(prism, seamA, seamB);
  grp.add(coreGrp);

  // Helper to build segmented chunky voxel orbital rings
  const makeVoxelRing = (radius, segs, colorHex, boxSize) => {
    const rg = new THREE.Group();
    const rMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.68,
      roughness: 0.28,
      flatShading: true
    });
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const b = new THREE.Mesh(new THREE.BoxGeometry(boxSize, boxSize * 0.72, boxSize * 1.15), rMat);
      b.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius);
      b.rotation.y = -a + Math.PI / 2;
      rg.add(b);
    }
    return rg;
  };

  const ringA = makeVoxelRing(1.06, 18, 0xF472B6, 0.22); // magenta
  ringA.rotation.set(0.55, 0.2, 0.45);
  const ringB = makeVoxelRing(1.22, 20, 0x8B5CF6, 0.20); // violet
  ringB.rotation.set(-0.62, 0.4, -0.35);
  const ringC = makeVoxelRing(1.36, 22, 0x22D3EE, 0.19); // electric cyan
  ringC.rotation.set(1.18, -0.25, 0.12);
  grp.add(ringA, ringB, ringC);

  // Two translucent pixel accretion ribbons
  const ribMatA = new THREE.MeshBasicMaterial({
    color: 0xC084FC,
    transparent: true,
    opacity: 0.46,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const ribMatB = new THREE.MeshBasicMaterial({
    color: 0x67E8F9,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const ribbonA = new THREE.Mesh(new THREE.RingGeometry(1.42, 1.72, 20, 1, 0, Math.PI * 1.35), ribMatA);
  ribbonA.rotation.x = Math.PI * 0.36;
  const ribbonB = new THREE.Mesh(new THREE.RingGeometry(1.50, 1.78, 20, 1, Math.PI * 0.6, Math.PI * 1.2), ribMatB);
  ribbonB.rotation.x = -Math.PI * 0.38;
  grp.add(ribbonA, ribbonB);

  // 12 spiraling dust flecks
  const moteMat = new THREE.MeshBasicMaterial({ color: 0xE2E8F0 });
  const accretionMotes = [];
  for (let mi = 0; mi < 12; mi++) {
    const mm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.11), moteMat);
    grp.add(mm);
    accretionMotes.push({
      mesh: mm,
      ang: (mi / 12) * Math.PI * 2,
      yOff: (Math.random() - 0.5) * 0.85,
      startR: 1.85 + Math.random() * 0.65
    });
  }

  grp.userData = { coreGrp, ringA, ringB, ringC, ribbonA, ribbonB, accretionMotes };
  return grp;
}

export function createOverclockRigVisual(THREE, runnerRig) {
  const grp = new THREE.Group();
  grp.visible = false;
  grp.position.set(0, 0.04, -0.34);

  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1E293B, roughness: 0.46, metalness: 0.62, flatShading: true });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.38, metalness: 0.55, flatShading: true });
  const limeMat = new THREE.MeshBasicMaterial({ color: 0x4ADE80 });
  const mintMat = new THREE.MeshBasicMaterial({ color: 0xDCFCE7 });

  // Armored spine chassis + shoulder straps
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.92, 0.30), frameMat);
  const coreBar = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.64, 0.34), limeMat);
  const strapL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.48), trimMat);
  strapL.position.set(-0.32, 0.44, 0.16);
  const strapR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.48), trimMat);
  strapR.position.set(0.32, 0.44, 0.16);
  grp.add(spine, coreBar, strapL, strapR);

  // Two angled glowing lime-emerald capacitor wing fins
  const finCores = [];
  [-1, 1].forEach((side) => {
    const finGrp = new THREE.Group();
    finGrp.position.set(side * 0.44, 0.42, -0.14);
    finGrp.rotation.set(-0.28, 0, -side * 0.48);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.12, 0.34), frameMat);
    housing.position.y = 0.50;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.88, 0.18), limeMat);
    blade.position.set(0, 0.54, -0.12);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.22), mintMat);
    tip.position.set(0, 1.04, -0.06);
    finGrp.add(housing, blade, tip);
    grp.add(finGrp);
    finCores.push(blade);
  });

  // Two lower thruster vent pods with spinning chevron vent rings
  const ventRings = [];
  [-1, 1].forEach((side) => {
    const pod = new THREE.Group();
    pod.position.set(side * 0.44, -0.20, -0.22);
    const cowl = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.30, 0.36, 8), frameMat);
    cowl.rotation.x = Math.PI / 2;
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.40, 8), mintMat);
    core.rotation.x = Math.PI / 2;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 5, 8), limeMat);
    ring.position.z = -0.20;
    pod.add(cowl, core, ring);
    grp.add(pod);
    ventRings.push(ring);
  });

  // 4 crackling electric mint shoulder arcs
  const arcMat = new THREE.LineBasicMaterial({ color: 0x86EFAC, transparent: true, opacity: 0.9 });
  const arcs = [];
  for (let i = 0; i < 4; i++) {
    const side = i < 2 ? -1 : 1;
    const pts = [
      new THREE.Vector3(side * 0.32, 0.45, 0.12),
      new THREE.Vector3(side * 0.62, 0.68, 0.04),
      new THREE.Vector3(side * 0.52, 0.92, -0.10),
      new THREE.Vector3(side * 0.72, 1.12, -0.14)
    ];
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), arcMat);
    grp.add(line);
    arcs.push({ line, side, seed: i * 1.9 });
  }

  if (runnerRig && runnerRig.torso) {
    runnerRig.torso.add(grp);
  }

  return {
    grp,
    setVisible(v) {
      grp.visible = Boolean(v);
    },
    update(timeSec, speed, visible) {
      grp.visible = Boolean(visible);
      if (!visible) return;
      const spinSpd = 6.0 + Math.min(12.0, speed * 0.9);
      ventRings.forEach((vr, idx) => {
        vr.rotation.z = timeSec * spinSpd * (idx === 0 ? 1 : -1);
      });
      const pulse = 0.88 + 0.18 * Math.sin(timeSec * 16.0);
      finCores.forEach((fc) => fc.scale.set(pulse, 1, 1));
      arcs.forEach((ar) => {
        ar.line.visible = Math.sin(timeSec * 28.0 + ar.seed) > -0.15;
        ar.line.rotation.z = Math.sin(timeSec * 21.0 + ar.seed) * 0.22;
      });
    }
  };
}
