// Stylized High-Craft VFX System for DODGE IT (Three.js r128)
// Cohesive voxel/editorial aesthetic: procedural noise shaders, normal-mapped
// ground crack decals, instanced voxel debris & bloom sparks, Fresnel rim glow,
// volumetric dust plumes, ground contact AO, and leap target reticle.

const MAX_DEBRIS = 260;
const MAX_SPARKS = 180;
const MAX_CRACKS = 12;
const MAX_SHOCKWAVES = 28;
const MAX_PLUMES = 28;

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

    // Trailing energy dissolve
    float trail = smoothstep(outer - 0.36, outer, r) * (1.0 - smoothstep(outer - 0.02, outer + 0.06, r));
    trail *= (0.45 + 0.75 * radialStreaks) * 0.55;

    // Hot leading Fresnel-like crest
    float crest = pow(band, 2.2);
    float dissolveMask = smoothstep(uProgress * 1.12 - 0.16, uProgress * 1.12 + 0.14, n * 0.85 + band * 0.45);
    float fade = (1.0 - smoothstep(0.55, 1.0, uProgress)) * uAlpha;

    float density = (band + trail) * dissolveMask * fade;
    if (density < 0.015) discard;

    vec3 col = mix(uColor, uHotColor, clamp(crest * 1.25 + (1.0 - uProgress) * 0.25, 0.0, 1.0));
    gl_FragColor = vec4(col * (1.0 + crest * 0.85), clamp(density, 0.0, 1.0));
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
    gl_FragColor = vec4(col * 1.25, a * (0.72 + 0.28 * uPulse));
  }
`;

const FRESNEL_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRESNEL_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uRimColor;
  uniform float uTime;
  uniform float uIntensity;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    float ndv = abs(dot(normalize(vNormalW), normalize(vViewDir)));
    float fresnel = pow(clamp(1.0 - ndv, 0.0, 1.0), 2.15);
    float band = 0.55 + 0.45 * sin(vLocalPos.y * 8.0 - uTime * 9.0);
    float shimmer = 0.72 + 0.28 * band;
    float alpha = clamp((fresnel * 0.92 + 0.06) * shimmer * uIntensity, 0.0, 0.95);
    if (alpha < 0.02) discard;
    vec3 col = mix(uColor, uRimColor, clamp(fresnel * 1.15, 0.0, 1.0));
    gl_FragColor = vec4(col * (1.1 + fresnel * 0.9), alpha);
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

  // Scorched radial crater center
  const scorch = actx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.44);
  scorch.addColorStop(0.0, 'rgba(18, 16, 22, 0.78)');
  scorch.addColorStop(0.35, 'rgba(28, 24, 30, 0.46)');
  scorch.addColorStop(0.75, 'rgba(35, 30, 36, 0.14)');
  scorch.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  actx.fillStyle = scorch;
  actx.fillRect(0, 0, size, size);

  // Stylized jagged radial fracture branches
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

      // Sub-branch crack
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

    // Main fissure stroke
    actx.lineCap = 'square';
    actx.strokeStyle = 'rgba(10, 8, 12, 0.92)';
    actx.lineWidth = 5.5;
    actx.beginPath();
    pts.forEach((pt, idx) => (idx === 0 ? actx.moveTo(pt.x, pt.y) : actx.lineTo(pt.x, pt.y)));
    actx.stroke();

    // Inner bright crack rim for crisp readability & selective bloom
    ectx.lineCap = 'square';
    ectx.strokeStyle = 'rgba(255, 232, 195, 0.92)';
    ectx.lineWidth = 2.6;
    ectx.beginPath();
    pts.forEach((pt, idx) => (idx === 0 ? ectx.moveTo(pt.x, pt.y) : ectx.lineTo(pt.x, pt.y)));
    ectx.stroke();

    // Roughness contrast inside fracture (glossy molten fissure vs matte dust)
    rctx.strokeStyle = '#383838';
    rctx.lineWidth = 4.2;
    rctx.beginPath();
    pts.forEach((pt, idx) => (idx === 0 ? rctx.moveTo(pt.x, pt.y) : rctx.lineTo(pt.x, pt.y)));
    rctx.stroke();
  }

  // Hot crater core emissive
  const core = ectx.createRadialGradient(cx, cy, 2, cx, cy, 34);
  core.addColorStop(0.0, 'rgba(255, 245, 220, 0.95)');
  core.addColorStop(0.55, 'rgba(255, 190, 110, 0.35)');
  core.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ectx.fillStyle = core;
  ectx.fillRect(0, 0, size, size);

  // Build heightfield from dark fissures for normal map generation
  const imgData = actx.getImageData(0, 0, size, size).data;
  for (let i = 0; i < size * size; i++) {
    const a = imgData[i * 4 + 3] / 255;
    const lum = (imgData[i * 4] + imgData[i * 4 + 1] + imgData[i * 4 + 2]) / (255 * 3);
    height[i] = 1.0 - a * (1.0 - lum * 0.5);
  }

  // Finite-difference tangent-space normal map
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

export function createStoneRoughnessTexture(THREE) {
  const size = 128;
  const cvs = document.createElement('canvas');
  cvs.width = size;
  cvs.height = size;
  const ctx = cvs.getContext('2d');
  let seed = 9001;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.fillStyle = '#d4d4d4';
  ctx.fillRect(0, 0, size, size);
  // Subtle chunky voxel roughness tiles for crisp matte-vs-gloss stylized PBR contrast
  const cell = 16;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const v = 188 + Math.floor(rand() * 52);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, cell, cell);
      ctx.strokeStyle = 'rgba(145,145,145,0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
    }
  }
  const tex = new THREE.CanvasTexture(cvs);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createStylizedVfx(THREE, scene) {
  const vfxGroup = new THREE.Group();
  scene.add(vfxGroup);

  const crackBundle = createCrackTextureBundle(THREE);
  const aoTex = createContactAOTexture(THREE);
  const quadGeo = new THREE.PlaneGeometry(1, 1);
  const coneGeo = new THREE.CylinderGeometry(1.15, 0.36, 1.0, 14, 1, true);

  // --- Instanced Voxel Debris Pool (gravity + bounce + angular spin) ---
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

  // --- Instanced High-Luminance Spark Pool (catches selective bloom) ---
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

  // --- Active procedural shockwaves, dust plumes, and crack decals ---
  const activeWaves = [];
  const activePlumes = [];
  const activeCracks = [];

  // --- Player Ground Contact Ambient Occlusion Blob ---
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
  contactAO.position.set(0, 0.028, 0);
  contactAO.visible = false;
  vfxGroup.add(contactAO);

  // --- Stylized Leap Landing Target Reticle ---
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
  leapReticle.position.set(0, 0.055, 0);
  leapReticle.visible = false;
  vfxGroup.add(leapReticle);

  // --- Player Fresnel Rim Aura (visible when a Brawl skill is primed/active) ---
  const skillAuraMat = new THREE.ShaderMaterial({
    vertexShader: FRESNEL_VERT,
    fragmentShader: FRESNEL_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(0xEF4444) },
      uRimColor: { value: new THREE.Color(0xFEF08A) },
      uTime: { value: 0 },
      uIntensity: { value: 0 }
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide
  });
  const skillAura = new THREE.Mesh(new THREE.OctahedronGeometry(0.92, 1), skillAuraMat);
  skillAura.scale.set(0.86, 1.32, 0.86);
  skillAura.visible = false;
  vfxGroup.add(skillAura);

  function spawnDebris(x, y, z, colorHex, count = 10, upward = 4.6, spread = 4.8) {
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
      if (i % 3 === 0) tmpColor.offsetHSL(0, 0, 0.12);
      else if (i % 4 === 0) tmpColor.multiplyScalar(0.68);
      debrisMesh.setColorAt(idx, tmpColor);
    }
    if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
  }

  function spawnSparks(x, y, z, colorHex, count = 10, upward = 5.5, spread = 8.2) {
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

      tmpColor.setHex(colorHex).lerp(new THREE.Color(0xFFFBEB), 0.45);
      sparkMesh.setColorAt(idx, tmpColor);
    }
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
  }

  function spawnShockwave(x, z, colorHex, maxScale = 3.2, opts = {}) {
    const heavy = Boolean(opts.heavy);
    const count = heavy ? 2 : 1;
    for (let k = 0; k < count; k++) {
      while (activeWaves.length >= MAX_SHOCKWAVES) {
        const old = activeWaves.shift();
        vfxGroup.remove(old.mesh);
        old.mat.dispose();
      }
      const hotCol = new THREE.Color(colorHex).lerp(new THREE.Color(0xFFFBEB), 0.65);
      const mat = new THREE.ShaderMaterial({
        vertexShader: SHOCKWAVE_VERT,
        fragmentShader: SHOCKWAVE_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color(colorHex) },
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
      mesh.position.set(x, 0.06 + k * 0.035, z);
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

  function spawnGroundCrack(x, z, radius = 3.6, colorHex = 0xEF4444) {
    while (activeCracks.length >= MAX_CRACKS) {
      const old = activeCracks.shift();
      vfxGroup.remove(old.mesh);
      old.mat.dispose();
    }
    const mat = new THREE.MeshStandardMaterial({
      map: crackBundle.albedoMap,
      normalMap: crackBundle.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: crackBundle.roughnessMap,
      roughness: 0.9,
      metalness: 0.05,
      emissive: new THREE.Color(colorHex),
      emissiveMap: crackBundle.emissiveMap,
      emissiveIntensity: 1.75,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const mesh = new THREE.Mesh(quadGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(x, 0.032, z);
    const dia = Math.max(2.8, radius * 1.9);
    mesh.scale.set(dia, dia, 1);
    mesh.receiveShadow = true;
    vfxGroup.add(mesh);
    activeCracks.push({ mesh, mat, age: 0, dur: 4.4 });
  }

  function spawnDustPlume(x, z, radius = 2.6, colorHex = 0xE2E8F0, withCone = true) {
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
          uColor: { value: new THREE.Color(colorHex).lerp(new THREE.Color(0xF8FAFC), 0.55) },
          uProgress: { value: 0 },
          uSeed: { value: Math.random() * 40.0 }
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(quadGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x + Math.cos(a) * dist, 0.14 + Math.random() * 0.2, z + Math.sin(a) * dist);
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
      const coneMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(x, 0.55, z);
      cone.scale.set(radius * 0.45, 0.85, radius * 0.45);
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
      const mat = new THREE.MeshStandardMaterial({
        map: crackBundle.albedoMap,
        normalMap: crackBundle.normalMap,
        roughness: 0.95,
        color: 0x09060D,
        emissive: 0x6B21A8,
        emissiveMap: crackBundle.emissiveMap,
        emissiveIntensity: 0.85,
        transparent: true,
        opacity: 0.98
      });
      const mesh = new THREE.Mesh(quadGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.scale.set(radius * 2.05, radius * 2.05, 1);
      mesh.position.y = 0.04;
      return mesh;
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
    mesh.position.y = 0.05;
    return mesh;
  }

  function updateContactAO(x, y, z, visible) {
    contactAO.visible = Boolean(visible);
    if (!visible) return;
    const h = Math.max(0, y);
    const sc = Math.max(0.75, 1.35 - h * 0.07);
    contactAO.position.set(x, 0.028, z);
    contactAO.scale.set(sc, sc, 1);
    contactAO.material.opacity = Math.max(0.20, 0.72 - h * 0.075);
  }

  function updateLeapReticle(x, z, radius, visible, timeSec, pulse = 0.65, colorHex = 0xEF4444) {
    leapReticle.visible = Boolean(visible);
    if (!visible) return;
    leapReticle.position.set(x, 0.055, z);
    leapReticle.scale.set(radius * 2.0, radius * 2.0, 1);
    leapReticleMat.uniforms.uTime.value = timeSec;
    leapReticleMat.uniforms.uPulse.value = pulse;
    leapReticleMat.uniforms.uColor.value.setHex(colorHex);
  }

  function updateSkillAura(x, y, z, visible, timeSec, colorHex = 0xEF4444, intensity = 0.95) {
    skillAura.visible = Boolean(visible);
    if (!visible) return;
    skillAura.position.set(x, Math.max(0, y) + 0.72, z);
    skillAura.rotation.y = timeSec * 1.9;
    skillAuraMat.uniforms.uTime.value = timeSec;
    skillAuraMat.uniforms.uIntensity.value = intensity;
    skillAuraMat.uniforms.uColor.value.setHex(colorHex);
  }

  function update(dt, timeSec) {
    // 1. Instanced Voxel Debris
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

    // 2. Instanced Bloom Sparks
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

    // 3. Procedural Noise Shockwaves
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

    // 4. Stylized Volumetric Dust Plumes & Radial Impact Cones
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

    // 5. Normal-Mapped Ground Crack Decals (cool emissive -> alpha fade)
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
      c.mat.emissiveIntensity = Math.max(0, 1.75 * (1 - Math.min(1, p * 2.4)));
      if (p > 0.65) {
        c.mat.opacity = Math.max(0, 0.96 * (1 - (p - 0.65) / 0.35));
      }
    }

    if (leapReticle.visible) leapReticleMat.uniforms.uTime.value = timeSec;
    if (skillAura.visible) skillAuraMat.uniforms.uTime.value = timeSec;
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
    skillAura.visible = false;
  }

  return {
    spawnDebris,
    spawnSparks,
    spawnShockwave,
    spawnGroundCrack,
    spawnDustPlume,
    createFresnelHalo,
    createEnergyFieldMesh,
    updateContactAO,
    updateLeapReticle,
    updateSkillAura,
    update,
    clear
  };
}
