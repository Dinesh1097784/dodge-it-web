import * as THREE from 'three';
import { BRAWL_SKILLS } from '@shared/brawlConstants';
import {
  ARENA_MATERIALS,
  getSkillLevelMultipliers,
  getSkillUpgradeCost,
  MAX_SKILL_LEVEL,
  SKILL_MATERIAL_THEME,
} from '@shared/progression';
import type { BrawlSkillId, ProgressionSnapshot, SkillLoadoutState, ThemeKey } from '@shared/types';

export interface YggdrasilTreeCallbacks {
  onToast: (msg: string) => void;
  onSkillsChanged: (state: SkillLoadoutState) => void;
  onProgressionUpdated?: (snapshot: ProgressionSnapshot) => void;
  requireUsername: () => boolean;
  ensureSignedIn?: () => Promise<boolean>;
}

interface ThemeSpec {
  sky: string[];
  r: string[];
  leaf: string[];
  grass: string[];
  fl: string[];
}

const TH: Record<ThemeKey, ThemeSpec> = {
  slate: {
    sky: ['#070a14', '#0a0f1e', '#0e1528', '#121b32', '#17223d', '#1d2a48', '#243456'],
    r: ['#19223a', '#2e4a6a', '#141c30', '#2a3a58'],
    leaf: ['#152c40', '#1f4a63', '#2f7390', '#5cc8e8', '#c4f4ff'],
    grass: ['#7fe4ff', '#2f7f96', '#1f4f66'],
    fl: ['#5cc8f2', '#ff7a50'],
  },
  forest: {
    sky: ['#05140f', '#082018', '#0c2c20', '#123a28', '#1b4a30', '#2a5c38', '#427044'],
    r: ['#173d2e', '#3a6e48', '#0f2c22', '#2a5236'],
    leaf: ['#12301c', '#1f5228', '#347a30', '#6ab43c', '#c0ea6a'],
    grass: ['#a6e05c', '#57a84a', '#2f7045'],
    fl: ['#d8ff7a', '#8fd04a'],
  },
  sunset: {
    sky: ['#2a1440', '#4a1c4c', '#7a2a50', '#ad3f4a', '#d86040', '#ee8a44', '#f8b858'],
    r: ['#6a2a4a', '#c05a50', '#3a1838', '#7a3448'],
    leaf: ['#4a1420', '#8a2a22', '#c8482a', '#f07a30', '#ffc060'],
    grass: ['#f0b050', '#b8703a', '#7a4432'],
    fl: ['#ffb040', '#ff6a30'],
  },
  office: {
    sky: ['#4a4652', '#56525e', '#625e68', '#6e6872', '#79727a', '#847c82', '#8f868a'],
    r: ['#3c3a48', '#77707e', '#2a2a38', '#565264'],
    leaf: ['#1e3a2a', '#2e5a3a', '#4a804a', '#7aaa5a', '#c8e08a'],
    grass: ['#b8a070', '#8a7450', '#5e5040'],
    fl: ['#f4f0e0', '#ffd870'],
  },
  city: {
    sky: ['#04050d', '#080a18', '#0c1024', '#121730', '#1a1e3c', '#262648', '#372e54'],
    r: ['#1a1d34', '#3a4066', '#0e1122', '#262a46'],
    leaf: ['#2a1844', '#4a2668', '#7a388a', '#c858a8', '#ff9ed0'],
    grass: ['#8a94b0', '#565e7a', '#363c54'],
    fl: ['#9ac8ff', '#ff5060'],
  },
};

type ShortKey =
  | 'anchor'
  | 'meteor'
  | 'leap'
  | 'grapple'
  | 'reflect'
  | 'decoy'
  | 'chrono'
  | 'whip'
  | 'wall'
  | 'surge'
  | 'vortex';

const SHORT_TO_ID: Record<ShortKey, BrawlSkillId> = {
  anchor: 'anchor_slam',
  meteor: 'meteor_surf',
  leap: 'hulk_leap',
  grapple: 'grapple_slingshot',
  reflect: 'kinetic_reflector',
  decoy: 'phantom_decoy',
  chrono: 'chrono_blink',
  whip: 'shockwave_whip',
  wall: 'tectonic_wall',
  surge: 'overclock_surge',
  vortex: 'vortex_swap',
};

const TREE_OFFSET_X = 10; // Shifted left from 55 so right column stays 100% clear for the postcard

const SKILL_NODES: Array<[ShortKey, string, number, number]> = [
  ['leap', 'Hulk Leap', 306, 498],
  ['grapple', 'Grapple', 624, 498],
  ['wall', 'Wall', 162, 438],
  ['surge', 'Surge', 768, 438],
  ['anchor', 'Anchor', 174, 288],
  ['meteor', 'Meteor', 756, 288],
  ['whip', 'Whip', 330, 342],
  ['vortex', 'Vortex', 600, 342],
  ['reflect', 'Absorb', 312, 174],
  ['decoy', 'Decoy', 618, 174],
  ['chrono', 'Chrono', 465, 126],
];

const ICON_PATHS: Record<ShortKey, string> = {
  anchor:
    'M3 0h2v1h-2zM2 2h4v1h-4zM3 1h2v5h-2zM0 4h1v2h-1zM7 4h1v2h-1zM1 6h6v1h-6zM3 7h2v1h-2z',
  meteor: 'M0 0h2v1h-2zM1 1h2v1h-2zM2 2h2v1h-2zM4 3h3v1h-3zM3 4h5v3h-5zM4 7h3v1h-3z',
  leap: 'M3 0h2v2h-2zM0 0h1v1h-1zM7 0h1v1h-1zM1 1h1v1h-1zM6 1h1v1h-1zM0 3h8v2h-8zM3 5h2v3h-2zM1 6h1v1h-1zM6 6h1v1h-1z',
  grapple: 'M4 0h1v6h-1zM1 4h1v2h-1zM2 6h2v1h-2zM1 3h2v1h-2zM3 0h3v1h-3z',
  reflect: 'M1 0h6v4h-6zM2 4h4v2h-4zM3 6h2v2h-2z',
  decoy:
    'M2 0h4v1h-4zM1 1h6v1h-6zM0 2h2v2h-2zM3 2h2v2h-2zM6 2h2v2h-2zM0 4h8v3h-8zM0 7h2v1h-2zM3 7h2v1h-2zM6 7h2v1h-2z',
  chrono: 'M2 0h4v1h-4zM1 1h1v6h-1zM6 1h1v6h-1zM2 7h4v1h-4zM3 2h2v2h-2zM4 4h2v1h-2z',
  whip: 'M0 5h2v1h-2zM2 3h2v2h-2zM4 1h2v2h-2zM6 0h2v3h-2zM5 3h2v2h-2zM3 5h2v2h-2z',
  wall: 'M0 1h2v7h-2zM6 1h2v7h-2zM2 2h4v5h-4zM2 0h4v1h-4z',
  surge: 'M4 0h2v3h2v1h-4v4h-1v-4h-3v-1h3v-3z',
  vortex: 'M2 0h4v1h-4zM0 2h2v4h-2zM6 2h2v4h-2zM2 7h4v1h-4zM3 3h2v2h-2z',
};

const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const W = 400;
const H = 254;

interface FxEntry {
  halo: THREE.Sprite;
  orb: THREE.Mesh;
  vein: THREE.ShaderMaterial;
  x: number;
  y: number;
}

export class YggdrasilSkillTreeController {
  private modal: HTMLElement | null;
  private wrapEl: HTMLElement | null;
  private stageEl: HTMLElement | null;
  private sceneEl: HTMLElement | null;
  private uiEl: HTMLElement | null;
  private hudEl: HTMLElement | null;

  private callbacks: YggdrasilTreeCallbacks;
  private state: SkillLoadoutState = {
    skillPoints: 3,
    unlockedSkills: ['hulk_leap', 'grapple_slingshot'],
    equippedSkills: ['hulk_leap', 'grapple_slingshot'],
  };
  private theme: ThemeKey = 'slate';
  private selectedSkill: BrawlSkillId = 'hulk_leap';
  private coins = 0;
  private level = 1;
  private maxSlots: 3 | 4 = 3;
  private skillLevels: Partial<Record<BrawlSkillId, number>> = {};
  private materials: ProgressionSnapshot['materials'] | null = null;
  private feedbackMsg: string | null = null;
  private feedbackTone: 'ok' | 'err' = 'ok';
  private feedbackTimer: number | null = null;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.OrthographicCamera | null = null;
  private layers: Array<() => void> = [];
  private fx: Partial<Record<ShortKey, FxEntry>> = {};
  private orbTextures: {
    eq: THREE.CanvasTexture;
    own: THREE.CanvasTexture;
    lock: THREE.CanvasTexture;
  } | null = null;
  private timeUniform: { value: number } = { value: 0 };
  private parts: THREE.Mesh[] = [];
  private flashMesh: THREE.Mesh | null = null;
  private backMesh: THREE.Mesh | null = null;
  private frontMesh: THREE.Mesh | null = null;
  private trunkMesh: THREE.Mesh | null = null;
  private curRenderedTheme: ThemeKey = 'slate';
  private rafId: number | null = null;
  private animStartMs = 0;

  private boundResize = () => this.fitStage();

  constructor(callbacks: YggdrasilTreeCallbacks) {
    this.callbacks = callbacks;
    this.modal = document.getElementById('brawl-skill-modal');
    this.wrapEl = document.getElementById('ygg-stage-wrap');
    this.stageEl = document.getElementById('ygg-stage');
    this.sceneEl = document.getElementById('ygg-scene');
    this.uiEl = document.getElementById('ygg-ui');
    this.hudEl = document.getElementById('ygg-hud');

    window.addEventListener('resize', this.boundResize);
  }

  getSkills(): SkillLoadoutState {
    return this.state;
  }

  async refreshFromServer(): Promise<void> {
    try {
      const res = await fetch(`/api/skills?_t=${Date.now()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean } & Partial<SkillLoadoutState>;
      if (data.ok && Array.isArray(data.unlockedSkills) && Array.isArray(data.equippedSkills)) {
        this.state = {
          skillPoints: typeof data.skillPoints === 'number' ? data.skillPoints : 3,
          unlockedSkills: data.unlockedSkills,
          equippedSkills: data.equippedSkills,
        };
        this.callbacks.onSkillsChanged(this.state);
        if (this.isOpen()) this.renderUi();
      }
    } catch {
      // Ignore offline error
    }
  }

  setSkillPoints(sp: number): void {
    this.state = { ...this.state, skillPoints: Math.max(0, Math.floor(sp)) };
    this.callbacks.onSkillsChanged(this.state);
    if (this.isOpen()) this.renderUi();
  }

  setEconomySummary(coins: number, level: number, sp?: number): void {
    this.coins = Math.max(0, Math.floor(coins));
    this.level = Math.max(1, Math.floor(level));
    if (typeof sp === 'number') {
      this.state = { ...this.state, skillPoints: Math.max(0, Math.floor(sp)) };
    }
    if (this.isOpen()) this.renderUi();
  }

  setProgressionData(snap: ProgressionSnapshot): void {
    this.coins = snap.coins;
    this.level = snap.level;
    this.maxSlots = snap.maxSkillSlots;
    this.skillLevels = snap.skillLevels;
    this.materials = snap.materials;
    this.state = { ...this.state, skillPoints: snap.skillPoints };
    if (this.isOpen()) this.renderUi();
  }

  private async upgradeSkill(skillId: BrawlSkillId): Promise<void> {
    if (!this.callbacks.requireUsername()) return;
    try {
      const res = await fetch('/api/progression/skill-upgrade', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skillId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        skillLevel?: number;
        snapshot?: ProgressionSnapshot;
      };
      if (!res.ok || !data.ok || !data.snapshot) {
        this.setFeedback(data.error || 'Upgrade failed.', 'err');
        return;
      }
      this.setProgressionData(data.snapshot);
      this.callbacks.onProgressionUpdated?.(data.snapshot);
      this.setFeedback(`${BRAWL_SKILLS[skillId].shortName} upgraded to LV ${data.skillLevel}!`, 'ok');
    } catch {
      this.setFeedback('Network error upgrading skill.', 'err');
    }
  }

  isOpen(): boolean {
    return Boolean(this.modal?.classList.contains('open'));
  }

  open(dailyTheme: ThemeKey): void {
    this.theme = TH[dailyTheme] ? dailyTheme : 'slate';
    if (this.modal) {
      this.modal.style.background = TH[this.theme].sky[0];
    }
    document.body.classList.add('skills-screen-active');
    this.modal?.classList.add('open');
    this.modal?.removeAttribute('inert');

    this.fitStage();
    this.ensureRenderer();
    if (this.curRenderedTheme !== this.theme) {
      this.curRenderedTheme = this.theme;
      this.layers.forEach((redraw) => redraw());
    }
    this.renderUi();
    this.startLoop();
    void this.refreshFromServer();
  }

  close(): void {
    document.body.classList.remove('skills-screen-active');
    this.modal?.classList.remove('open');
    this.modal?.setAttribute('inert', '');
    this.stopPreviewVideos();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private stopPreviewVideos(): void {
    const scope = this.hudEl ?? this.uiEl;
    scope?.querySelectorAll<HTMLVideoElement>('video.ygg-preview-video').forEach((v) => {
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch {
        // ignore media teardown error
      }
    });
  }

  private fitStage(): void {
    if (!this.wrapEl || !this.stageEl) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const k = Math.max(w / 1200, h / 760);
    const scaledW = 1200 * k;
    const scaledH = 760 * k;
    const left = Math.min(0, Math.max(w - scaledW, (w - scaledW) * 0.35));
    const top = Math.min(0, Math.max(h - scaledH, (h - scaledH) * 0.28));
    this.stageEl.style.transform = `scale(${k})`;
    this.stageEl.style.left = `${left}px`;
    this.stageEl.style.top = `${top}px`;
  }

  private ensureRenderer(): void {
    if (this.renderer || !this.sceneEl) return;

    const scene = new THREE.Scene();
    const cam = new THREE.OrthographicCamera(0, W, H, 0, -10, 10);
    const r = new THREE.WebGLRenderer();
    r.setPixelRatio(1);
    r.setSize(W, H, false);
    r.domElement.style.cssText = 'width:1200px;height:762px;image-rendering:pixelated';
    this.sceneEl.innerHTML = '';
    this.sceneEl.appendChild(r.domElement);

    this.renderer = r;
    this.scene = scene;
    this.camera = cam;
    this.curRenderedTheme = this.theme;
    this.layers = [];
    this.parts = [];
    this.fx = {};

    let seed = 5;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const dith = (v: number, x: number, y: number, n: number) =>
      Math.max(0, Math.min(n - 1, Math.floor(v * (n - 1) + (BAY[(x & 3) + (y & 3) * 4] + 0.5) / 16)));
    const getPal = () => TH[this.curRenderedTheme];
    const time = this.timeUniform;
    const bend =
      'float bend(float y){float h=clamp((y-44.0)/200.0,0.0,1.0);return (sin(t*1.1)*2.6+sin(t*2.3+1.0)*0.8)*h*h;}';

    const layer = (
      z: number,
      draw: (px: (x: number, y: number, col: string, w?: number, h?: number) => void) => void,
      flutter?: number,
    ): THREE.Mesh => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d')!;
      const px = (x: number, y: number, col: string, w?: number, h?: number) => {
        g.fillStyle = col;
        g.fillRect(x | 0, y | 0, w || 1, h || 1);
      };
      const s0 = seed;
      draw(px);
      const t = new THREE.CanvasTexture(c);
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.NearestFilter;
      t.generateMipmaps = false;

      const mat =
        flutter === undefined
          ? new THREE.MeshBasicMaterial({ map: t, transparent: true })
          : new THREE.ShaderMaterial({
              transparent: true,
              uniforms: {
                map: { value: t },
                t: time,
                f: { value: flutter },
              },
              vertexShader:
                'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
              fragmentShader: `uniform sampler2D map;uniform float t,f;varying vec2 u;${bend}void main(){float Y=floor(u.y*254.0),X=floor(u.x*400.0);float d=floor(bend(Y)+f*sin(t*2.6+floor(Y/7.0)*1.7+floor(X/9.0)*2.3)+0.5);vec4 c=texture2D(map,u-vec2(d/400.0,0.0));if(c.a<0.5)discard;gl_FragColor=c;}`,
            });

      const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
      m.position.set(W / 2, H / 2, z);
      m.renderOrder = z;
      scene.add(m);
      this.layers.push(() => {
        const keep = seed;
        seed = s0;
        g.clearRect(0, 0, W, H);
        draw(px);
        seed = keep;
        t.needsUpdate = true;
      });
      return m;
    };

    // Theme scenery sky layer
    layer(0, (px) => {
      const K = getPal();
      const cur = this.curRenderedTheme;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          px(x, y, K.sky[dith(y / 230, x, y, 7)]);
        }
      }
      const disc = (X: number, Y: number, R: number, a: string, b: string) => {
        for (let y = -R; y <= R; y++) {
          for (let x = -R; x <= R; x++) {
            const d = Math.hypot(x, y);
            if (d < R) px(X + x, Y + y, Math.hypot(x - R / 3, y + R / 4) < R * 0.75 ? a : b);
          }
        }
      };
      if (cur === 'slate') {
        for (let x = 0; x < W; x += 20) {
          for (let y = 10; y < 200; y += 20) px(x, y, '#2a3c60');
        }
      } else if (cur === 'forest') {
        disc(332, 48, 18, '#eaffd8', '#b8d8a0');
        for (let y = 0; y < 200; y++) {
          for (const X of [40, 92, 300]) {
            for (let x = 0; x < 18; x++) {
              if (BAY[(x & 3) + (y & 3) * 4] < 3) px(X + x + y * 0.35, y, '#4f8a58');
            }
          }
        }
      } else if (cur === 'sunset') {
        disc(320, 150, 34, '#fff0b0', '#ffc860');
        for (let y = 152; y < 186; y += 6) px(280, y, '#ee8a44', 80, 2);
        [
          [30, 60],
          [250, 34],
          [60, 110],
        ].forEach(([x, y]) => {
          px(x, y, '#f09a70', 52, 3);
          px(x + 10, y - 3, '#f09a70', 26, 3);
        });
      } else if (cur === 'office') {
        for (let X = 8; X < W; X += 66) {
          px(X, 30, '#2c2a36', 56, 130);
          px(X + 3, 33, '#8fc0e0', 50, 124);
          px(X + 3, 100, '#b8dcf0', 50, 57);
          px(X + 27, 33, '#2c2a36', 2, 124);
          px(X + 3, 90, '#2c2a36', 50, 2);
          if (X > 90) px(X + 12, 6, '#fff6d0', 32, 4);
        }
      } else if (cur === 'city') {
        disc(332, 44, 14, '#e8ecff', '#a8b0d8');
        for (let i = 0; i < 90; i++) px(rnd() * W, rnd() * 90, '#6a74b0');
      }
    });

    const ridge = (z: number, base: number, col: number, rim: number, kind: number) =>
      layer(z, (px) => {
        const K = getPal();
        const cur = this.curRenderedTheme;
        const C = K.r[col];
        const R = K.r[rim];
        if (kind < 2 && (cur === 'forest' || cur === 'sunset')) {
          const a = cur === 'sunset' && kind === 0 ? 26 : 12;
          for (let x = 0; x < W; x++) {
            const y = Math.round(base + Math.sin(x * (0.022 + kind * 0.02)) * a + (Math.sin(x * 0.07 + 2) * a) / 3);
            px(x, y, C, 1, H - y);
            px(x, y, R);
          }
          if (cur === 'forest') {
            for (let x = 0; x < W; x += 6 + ((rnd() * 6) | 0)) {
              const h = 14 + rnd() * 30 * (kind + 1);
              for (let i = 0; i < h; i++) {
                const w = 1 + (i % 6) + ((i / 5) | 0);
                px(x - w / 2, base + 14 - h + i, C, w + 1, 1);
              }
            }
          }
          return;
        }
        for (let x = -4; x < W; ) {
          const w = 14 + ((rnd() * 22) | 0);
          const h =
            cur === 'city'
              ? 20 + rnd() * (80 - kind * 30)
              : cur === 'office'
                ? 14 + kind * 6 + rnd() * 8
                : 8 + rnd() * (34 - kind * 12);
          const y = (base + 14 - h) | 0;
          px(x, y, C, w, H - y);
          px(x, y, R, w, 1);
          if (cur === 'city') {
            for (let j = y + 4; j < base + 10; j += 6) {
              for (let i = x + 3; i < x + w - 3; i += 5) {
                if (rnd() < 0.35) px(i, j, rnd() < 0.7 ? '#ffd870' : '#7ad8ff', 2, 3);
              }
            }
          } else if (cur === 'slate') {
            const c = rnd() < 0.5 ? '#5cc8f2' : '#e86a44';
            for (let j = y + 4; j < y + 18; j += 4) px(x + 3, j, c, w - 6, 2);
          } else if (cur === 'office') {
            px(x + 4, y - 7, '#20202c', 11, 8);
            px(x + 5, y - 6, '#7ad8ff', 9, 5);
          }
          x += w + (cur === 'slate' ? 10 + ((rnd() * 14) | 0) : cur === 'office' ? 8 : 1);
        }
      });

    ridge(1, 160, 0, 1, 0);
    ridge(2, 190, 2, 3, 1);

    // Bezier tree limbs
    const bez = (p: number[][], t: number): [number, number] => {
      const u = 1 - t;
      return [
        u * u * p[0][0] + 2 * u * t * p[1][0] + t * t * p[2][0],
        u * u * p[0][1] + 2 * u * t * p[1][1] + t * t * p[2][1],
      ];
    };
    const P: Record<ShortKey, number[][]> = {
      leap: [
        [143, 198],
        [122, 176],
        [92, 166],
      ],
      grapple: [
        [147, 198],
        [168, 176],
        [198, 166],
      ],
      wall: [
        [92, 166],
        [68, 162],
        [44, 146],
      ],
      surge: [
        [198, 166],
        [222, 162],
        [246, 146],
      ],
      anchor: [
        [92, 166],
        [56, 134],
        [48, 96],
      ],
      meteor: [
        [198, 166],
        [234, 134],
        [242, 96],
      ],
      whip: [
        [142, 146],
        [124, 128],
        [100, 114],
      ],
      vortex: [
        [148, 146],
        [166, 128],
        [190, 114],
      ],
      reflect: [
        [143, 108],
        [122, 80],
        [94, 58],
      ],
      decoy: [
        [147, 108],
        [168, 80],
        [196, 58],
      ],
      chrono: [
        [146, 100],
        [148, 68],
        [145, 42],
      ],
    };

    const limbs: Array<[number[][], number, number]> = (Object.keys(P) as ShortKey[]).map((k) => [
      P[k],
      k === 'anchor' || k === 'meteor' || k === 'wall' || k === 'surge'
        ? 5
        : k === 'chrono'
          ? 6
          : 8,
      3,
    ]);
    limbs.push(
      [
        [
          [145, 222],
          [136, 170],
          [146, 100],
        ],
        30,
        11,
      ],
      [
        [
          [140, 215],
          [134, 210],
          [112, 224],
        ],
        13,
        2,
      ],
      [
        [
          [150, 215],
          [158, 210],
          [178, 224],
        ],
        13,
        2,
      ],
      [
        [
          [146, 104],
          [150, 76],
          [140, 44],
        ],
        11,
        3,
      ],
    );

    const wood = new Map<number, [number, number]>();
    limbs.forEach(([p, r0, r1]) => {
      for (let i = 0; i <= 120; i++) {
        const t = i / 120;
        const [cx, cy] = bez(p, t);
        const R = (r0 + (r1 - r0) * t) / 2;
        for (let y = Math.floor(cy - R); y <= cy + R; y++) {
          for (let x = Math.floor(cx - R); x <= cx + R; x++) {
            const d = Math.hypot(x - cx, y - cy);
            if (d <= R) {
              const k = x + y * W;
              const v = (x - cx) / (R + 0.1);
              const o = wood.get(k);
              if (!o || d / R < o[0]) wood.set(k, [d / R, v]);
            }
          }
        }
      }
    });

    const leafLayer = (z: number, clumps: number[][], isGold: boolean) =>
      layer(
        z,
        (px) => {
          const K = getPal();
          clumps.forEach(([X, Y, R]) => {
            for (let i = 0; i < R * R * 0.34; i++) {
              const a = rnd() * 6.283;
              const d = Math.sqrt(rnd()) * R;
              const cx = Math.round(X + Math.cos(a) * d);
              const cy = Math.round(Y + Math.sin(a) * d * 0.68);
              const lit = 0.5 - ((cy - Y) / R) * 0.7 - ((cx - X) / R) * 0.25 + (rnd() - 0.5) * 0.35;
              const c = Math.max(0, Math.min(3, Math.round(lit * 3)));
              const pal = isGold ? K.leaf : ['#14101e', K.leaf[0], K.leaf[0], K.leaf[1], K.leaf[2]];
              px(cx - 2, cy - 1, pal[c], 5, 3);
              px(cx - 1, cy - 2, pal[c], 3, 5);
              px(cx - 1, cy - 2, pal[Math.min(4, c + 1)], 2, 1);
              px(cx, cy + 2, pal[Math.max(0, c - 1)], 3, 1);
            }
          });
        },
        0.7,
      );

    this.backMesh = leafLayer(
      4,
      [
        [145, 52, 48],
        [92, 66, 34],
        [200, 66, 34],
        [55, 100, 26],
        [236, 100, 26],
        [44, 146, 22],
        [246, 146, 22],
        [145, 34, 34],
        [112, 34, 24],
        [180, 34, 24],
        [105, 85, 26],
        [188, 86, 26],
        [145, 75, 24],
        [70, 80, 22],
        [220, 82, 22],
      ],
      false,
    );

    this.trunkMesh = layer(
      5,
      (px) => {
        const bark = ['#22101c', '#3d1f26', '#5e3228', '#86502f', '#b97a3c'];
        wood.forEach(([d, v], k) => {
          const x = k % W;
          const y = (k / W) | 0;
          let c = dith(0.62 - v * 0.55, x, y, 4);
          if (((x * 3 + Math.sin(y * 0.13) * 5) | 0) % 7 === 0) c = Math.max(0, c - 1);
          if (d > 0.86) c = v < 0 ? 4 : 0;
          px(x, y, bark[c]);
        });
      },
      0,
    );

    this.frontMesh = leafLayer(
      6,
      [
        [145, 34, 28],
        [118, 44, 17],
        [176, 62, 19],
        [84, 72, 20],
        [208, 74, 20],
        [44, 108, 15],
        [248, 108, 15],
        [44, 146, 15],
        [246, 146, 15],
        [145, 66, 16],
        [58, 70, 14],
        [230, 66, 14],
        [96, 50, 16],
        [200, 52, 16],
        [118, 76, 13],
        [174, 90, 13],
        [30, 116, 10],
        [262, 116, 10],
      ],
      true,
    );

    // Ground layer
    layer(7, (px) => {
      const K = getPal();
      const cur = this.curRenderedTheme;
      const top = (x: number) => Math.round(222 - 14 * Math.exp(-((x - 200) ** 2) / 2600) + Math.sin(x * 0.07) * 2);
      for (let x = 0; x < W; x++) {
        const t = top(x);
        for (let y = t; y < H; y++) {
          const d = y - t;
          px(
            x,
            y,
            d < 2
              ? K.grass[0]
              : d < 6
                ? K.grass[1]
                : d < 9 + ((x * 7) % 5)
                  ? K.grass[2]
                  : ['#2a1830', '#3a2236', '#4a2c38'][dith(1 - d / 40 + (rnd() - 0.5) * 0.3, x, y, 3)],
          );
        }
      }
      for (let i = 0; i < 330; i++) {
        const x = (rnd() * W) | 0;
        const h = 2 + ((rnd() * 5) | 0);
        const y = top(x) + ((rnd() * 5) | 0);
        const c = K.grass[2 - (i % 3)];
        px(x, y - h, c, 1, h);
        px(x + (i % 2 ? 1 : -1), y - h - 1, c);
      }
      for (let i = 0; i < 34; i++) {
        const x = (rnd() * W) | 0;
        const y = top(x) - 2 + ((rnd() * 7) | 0);
        const c = ['#ff9ec4', '#fff3a0', '#8fd8ff'][i % 3];
        if (cur === 'office' || cur === 'city') continue;
        px(x, y + 1, K.grass[2], 1, 3);
        px(x - 1, y, c, 3, 1);
        px(x, y - 1, c, 1, 3);
        px(x, y, '#fff');
      }
      [
        [22, 232],
        [290, 230],
        [372, 236],
      ].forEach(([x, y]) => {
        px(x, y, '#565a7a', 12, 5);
        px(x + 2, y - 2, '#7d83a8', 7, 3);
        px(x, y + 4, '#2c2f4a', 12, 2);
      });
    });

    // Glows, Bayer-dithered orbs, and pulsing nerve sap veins
    const glowTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const g = c.getContext('2d')!;
      for (let i = 16; i > 0; i -= 2) {
        g.fillStyle = 'rgba(255,255,255,.11)';
        g.beginPath();
        g.arc(16, 16, i, 0, 7);
        g.fill();
      }
      const t = new THREE.CanvasTexture(c);
      t.magFilter = THREE.NearestFilter;
      return t;
    })();

    const spr = (col: number, size: number, z: number) => {
      const m = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTex,
          color: col,
          blending: THREE.AdditiveBlending,
          depthTest: false,
        }),
      );
      m.scale.set(size, size, 1);
      m.renderOrder = z;
      scene.add(m);
      return m;
    };

    const orbTex = (a: string, b: string, c: string) => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 27;
      const g = cv.getContext('2d')!;
      for (let y = 0; y < 27; y++) {
        for (let x = 0; x < 27; x++) {
          const d = Math.hypot(x - 13, y - 13);
          if (d > 13.2) continue;
          g.fillStyle =
            d > 11.8
              ? '#160b18'
              : d > 9.6
                ? a
                : dith(1 - Math.hypot(x - 9, y - 8) / 17, x, y, 3) > 1
                  ? c
                  : b;
          g.fillRect(x, y, 1, 1);
        }
      }
      const t = new THREE.CanvasTexture(cv);
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.NearestFilter;
      return t;
    };

    this.orbTextures = {
      eq: orbTex('#ffe27a', '#a8501c', '#e8892a'),
      own: orbTex('#8fe6ff', '#1f4f86', '#2f7fc0'),
      lock: orbTex('#7a7f9e', '#24263c', '#363a56'),
    };

    const parentMap: Partial<Record<ShortKey, ShortKey>> = {
      anchor: 'leap',
      wall: 'leap',
      meteor: 'grapple',
      surge: 'grapple',
    };

    const nerve = (id: ShortKey) => {
      const pos: number[] = [];
      const dist: number[] = [];
      const main: number[][] = [];
      const parentKey = parentMap[id];
      const base = P[parentKey ?? id];
      const y0 = base[0][1];
      for (let i = 0; i <= 30; i++) {
        const pt = bez(
          [
            [145, 222],
            [136, 170],
            [146, 100],
          ],
          i / 30,
        );
        if (pt[1] > y0 + 3) main.push(pt);
      }
      const segs = parentKey ? [base, P[id]] : [base];
      for (const seg of segs) {
        for (let i = 0; i <= 16; i++) main.push(bez(seg, i / 16));
      }
      const line = (a: number[], b: number[], d: number) => {
        const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])) || 1;
        for (let i = 0; i < n; i++) {
          const X = Math.floor(a[0] + ((b[0] - a[0]) * i) / n);
          const Y = Math.floor(a[1] + ((b[1] - a[1]) * i) / n);
          if (Y < 212 && wood.has(X + Y * W)) {
            pos.push(X + 0.5, H - Y - 0.5, 8);
            dist.push(d + i);
          }
        }
        return d + n;
      };
      let d = 0;
      let prev = main[0];
      main.forEach((pt, i) => {
        const q = [pt[0] + (rnd() - 0.5) * 1.6, pt[1] + (rnd() - 0.5) * 1.6];
        const d0 = d;
        d = line(prev, q, d);
        if (i % 3 === 1) {
          let a = q;
          let dd = d0;
          let dir = Math.atan2(q[1] - prev[1], q[0] - prev[0]) + (rnd() < 0.5 ? -1 : 1) * (0.7 + rnd() * 0.6);
          for (let j = 0; j < 3; j++) {
            dir += (rnd() - 0.5) * 1.3;
            const b = [a[0] + Math.cos(dir) * (5 - j), a[1] + Math.sin(dir) * (5 - j)];
            dd = line(a, b, dd);
            a = b;
          }
        }
        prev = q;
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('d', new THREE.Float32BufferAttribute(dist, 1));
      const m = new THREE.ShaderMaterial({
        transparent: true,
        depthTest: false,
        uniforms: {
          t: time,
          on: { value: 0 },
          c: { value: new THREE.Color() },
        },
        vertexShader: `uniform float t;attribute float d;varying float v;${bend}void main(){v=d;gl_PointSize=1.0;vec3 q=position;q.x+=floor(bend(floor(q.y))+0.5);gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.0);}`,
        fragmentShader:
          'uniform float t,on;uniform vec3 c;varying float v;void main(){float p=pow(fract(v/46.0-t*.8),7.0)*on;gl_FragColor=vec4(mix(c,vec3(1.0),p),mix(.45,.7+p*.3,on));}',
      });
      const pts = new THREE.Points(g, m);
      pts.position.x = TREE_OFFSET_X;
      pts.renderOrder = 8;
      scene.add(pts);
      return m;
    };

    for (const [key, , sx, sy] of SKILL_NODES) {
      const x = sx / 3;
      const y = H - sy / 3;
      const halo = spr(0xffa830, 56, 8);
      const orb = new THREE.Mesh(
        new THREE.PlaneGeometry(27, 27),
        new THREE.MeshBasicMaterial({ map: this.orbTextures.lock, transparent: true }),
      );
      orb.position.set(x, y, 9);
      orb.renderOrder = 9;
      scene.add(orb);
      halo.position.set(x, y, 8);
      const vein = nerve(key);
      this.fx[key] = { halo, orb, vein, x, y };
    }

    this.parts = Array.from({ length: 110 }, (_, i) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ transparent: true, depthTest: false }),
      );
      m.renderOrder = 11;
      m.userData = [rnd() * W, rnd(), rnd() * 6.3, i];
      scene.add(m);
      return m;
    });

    this.flashMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(W, H),
      new THREE.MeshBasicMaterial({ color: 0xcfe0ff, transparent: true, opacity: 0, depthTest: false }),
    );
    this.flashMesh.position.set(W / 2, H / 2, 0);
    this.flashMesh.renderOrder = 12;
    scene.add(this.flashMesh);
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    this.animStartMs = performance.now();
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    const tick = (ms: number) => {
      if (!this.isOpen() || !this.renderer || !this.scene || !this.camera || !this.orbTextures) {
        this.rafId = null;
        return;
      }
      const t = still.matches ? 0 : (ms - this.animStartMs) / 1000;
      const cur = this.curRenderedTheme;
      const K = TH[cur];

      if (this.trunkMesh) this.trunkMesh.position.x = W / 2 + TREE_OFFSET_X;
      if (this.backMesh) this.backMesh.position.x = W / 2 + TREE_OFFSET_X;
      if (this.frontMesh) this.frontMesh.position.x = W / 2 + TREE_OFFSET_X;
      if (this.flashMesh) {
        (this.flashMesh.material as THREE.MeshBasicMaterial).opacity =
          cur === 'city' && !still.matches && t % 7 < 0.12 ? 0.35 : 0;
      }

      // Theme-specific atmospheric particles
      for (const m of this.parts) {
        const [x, q, p, i] = m.userData as [number, number, number, number];
        const mat = m.material as THREE.MeshBasicMaterial;
        let X = x;
        let Y = q * H;
        let w = 2;
        let h = 2;
        let a = 1;
        let rot = 0;
        let c = K.fl[i % 2];
        m.visible = true;
        if (cur === 'slate') {
          m.visible = i < 26;
          Y = ((q + t * 0.03) % 1) * H;
          w = h = i % 5 ? 3 : 6;
          rot = 0.785;
          a = 0.5 + 0.4 * Math.sin(t * 2 + p);
        } else if (cur === 'forest') {
          m.visible = i < 60;
          if (i < 30) {
            X = x + Math.sin(t * 0.5 + p) * 12;
            Y = 20 + q * 100 + Math.sin(t + p) * 7;
            a = 0.5 + 0.5 * Math.sin(t * 3 + p);
          } else {
            Y = H - ((q + t * 0.06) % 1) * H;
            X = x + Math.sin(t + p) * 14;
            w = 4;
            h = 2;
            rot = t * 2 + p;
            c = K.fl[1];
          }
        } else if (cur === 'sunset') {
          if (i < 6) {
            X = ((x + t * 16) % 440) - 20;
            Y = 190 + q * 40 + Math.sin(t + p) * 3;
            w = 7;
            h = Math.sin(t * 9 + p) > 0 ? 2 : 1;
            c = '#2a1030';
            rot = Math.sin(t * 9 + p) * 0.25;
          } else {
            m.visible = i < 60;
            Y = ((q + t * 0.09) % 1) * H;
            X = x + Math.sin(t * 1.5 + p) * 8;
            w = h = i % 4 ? 1 : 2;
            a = 1 - Y / H;
          }
        } else if (cur === 'office') {
          m.visible = i < 24;
          Y = H - ((q + t * 0.04) % 1) * H;
          X = x + Math.sin(t * 0.8 + p) * 22;
          w = 6;
          h = Math.max(1, Math.abs(Math.sin(t * 2 + p)) * 8);
          rot = Math.sin(t + p);
          c = '#f4f0e0';
        } else {
          Y = H - ((q + t * (0.9 + (i % 3) * 0.15)) % 1) * H;
          X = (((x - (t * 40) % W) + W) % W);
          w = 1;
          h = 6;
          rot = -0.18;
          a = 0.55;
          c = '#9ac8ff';
          if (i < 4) {
            X = 20 + i * 45 + (i > 1 ? 250 : 0);
            Y = 125;
            w = h = 4;
            rot = 0;
            c = '#ff4050';
            a = Math.sin(t * 4 + i) > 0 ? 1 : 0.15;
          }
        }
        m.position.set(Math.round(X), Math.round(Y), 9.5);
        m.scale.set(w, h, 1);
        m.rotation.z = rot;
        mat.color.set(c);
        mat.opacity = a;
      }

      this.timeUniform.value = t;

      // Sync orbs, sap glow veins, and floating UI icons with tree wind sway
      for (const [shortKey] of SKILL_NODES) {
        const f = this.fx[shortKey];
        if (!f) continue;
        const skillId = SHORT_TO_ID[shortKey];
        const own = this.state.unlockedSkills.includes(skillId);
        const eq = this.state.equippedSkills.includes(skillId);
        (f.orb.material as THREE.MeshBasicMaterial).map =
          this.orbTextures[eq ? 'eq' : own ? 'own' : 'lock'];
        const h = Math.max(0, Math.min(1, (f.y - 44) / 200));
        const dx = Math.round((Math.sin(t * 1.1) * 2.6 + Math.sin(t * 2.3 + 1) * 0.8) * h * h);
        f.orb.position.x = f.halo.position.x = f.x + dx;
        f.halo.visible = own;
        (f.halo.material as THREE.SpriteMaterial).color.setHex(eq ? 0xffa830 : 0x3fa8ff);
        f.vein.uniforms.on.value = own ? 1 : 0;
        f.vein.uniforms.c.value.setHex(eq ? 0xffb020 : own ? 0x35d8ff : 0x8b7fa8);

        const wrap = this.uiEl?.querySelector<HTMLElement>(`[data-ygg-node="${shortKey}"]`);
        if (wrap) wrap.style.transform = `translateX(${dx * 3}px)`;
      }

      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private setFeedback(msg: string, tone: 'ok' | 'err' = 'ok'): void {
    this.feedbackMsg = msg;
    this.feedbackTone = tone;
    if (this.feedbackTimer !== null) {
      window.clearTimeout(this.feedbackTimer);
      this.feedbackTimer = null;
    }
    this.callbacks.onToast(msg);
    if (this.isOpen()) this.renderUi();
    this.feedbackTimer = window.setTimeout(() => {
      this.feedbackMsg = null;
      this.feedbackTimer = null;
      if (this.isOpen()) this.renderUi();
    }, 3200);
  }

  private async ensureAuthForMutation(): Promise<boolean> {
    if (this.callbacks.ensureSignedIn) {
      const ok = await this.callbacks.ensureSignedIn();
      if (ok) {
        await this.refreshFromServer();
      } else {
        this.setFeedback('Sign in to save skill changes.', 'err');
      }
      return ok;
    }
    if (this.callbacks.requireUsername()) return true;
    this.setFeedback('Sign in to save skill changes.', 'err');
    return false;
  }

  private async unlockSkill(id: BrawlSkillId): Promise<void> {
    if (!(await this.ensureAuthForMutation())) return;
    try {
      const res = await fetch('/api/skills/unlock', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skillId: id }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string } & Partial<SkillLoadoutState>;
      if (!data.ok) {
        this.setFeedback(data.error || 'Cannot unlock skill', 'err');
        return;
      }
      this.state = {
        skillPoints: data.skillPoints ?? this.state.skillPoints,
        unlockedSkills: data.unlockedSkills ?? this.state.unlockedSkills,
        equippedSkills: data.equippedSkills ?? this.state.equippedSkills,
      };
      this.callbacks.onSkillsChanged(this.state);
      this.setFeedback(`Unlocked ${BRAWL_SKILLS[id].name}!`, 'ok');
    } catch {
      this.setFeedback('Network error unlocking skill', 'err');
    }
  }

  private async persistEquip(next: BrawlSkillId[], toastMsg?: string): Promise<void> {
    if (!(await this.ensureAuthForMutation())) return;
    try {
      const res = await fetch('/api/skills/equip', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ equippedSkills: next }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string } & Partial<SkillLoadoutState>;
      if (!data.ok) {
        this.setFeedback(data.error || 'Cannot update equipped skills', 'err');
        return;
      }
      this.state = {
        skillPoints: data.skillPoints ?? this.state.skillPoints,
        unlockedSkills: data.unlockedSkills ?? this.state.unlockedSkills,
        equippedSkills: data.equippedSkills ?? this.state.equippedSkills,
      };
      this.callbacks.onSkillsChanged(this.state);
      if (toastMsg) this.setFeedback(toastMsg, 'ok');
      else this.renderUi();
    } catch {
      this.setFeedback('Network error equipping skill', 'err');
    }
  }

  private async equipSkill(skillId: BrawlSkillId): Promise<void> {
    if (!this.state.unlockedSkills.includes(skillId)) {
      this.setFeedback('Unlock this skill first.', 'err');
      return;
    }
    if (this.state.equippedSkills.includes(skillId)) {
      this.setFeedback(`${BRAWL_SKILLS[skillId].shortName} is already equipped.`, 'ok');
      return;
    }
    if (this.state.equippedSkills.length >= this.maxSlots) {
      this.setFeedback(`All ${this.maxSlots} slots full — unequip a skill first.`, 'err');
      return;
    }
    const next = [...this.state.equippedSkills, skillId];
    await this.persistEquip(next, `Equipped ${BRAWL_SKILLS[skillId].shortName}`);
  }

  private async unequipSkill(skillId: BrawlSkillId): Promise<void> {
    if (!this.state.equippedSkills.includes(skillId)) {
      this.setFeedback(`${BRAWL_SKILLS[skillId].shortName} is not equipped.`, 'ok');
      return;
    }
    const next = this.state.equippedSkills.filter((id) => id !== skillId);
    await this.persistEquip(next, `Unequipped ${BRAWL_SKILLS[skillId].shortName}`);
  }

  private renderUi(): void {
    if (!this.uiEl) return;
    const selDef = BRAWL_SKILLS[this.selectedSkill];
    const hasSel = this.state.unlockedSkills.includes(this.selectedSkill);
    const selSlotIdx = this.state.equippedSkills.indexOf(this.selectedSkill);
    const reqMet = !selDef.requires || this.state.unlockedSkills.includes(selDef.requires);

    const nodesHtml = SKILL_NODES.map(([shortKey, label, sx, sy]) => {
      const id = SHORT_TO_ID[shortKey];
      const def = BRAWL_SKILLS[id];
      const own = this.state.unlockedSkills.includes(id);
      const eq = this.state.equippedSkills.includes(id);
      const isSel = id === this.selectedSkill;
      const tagClass = [
        'ygg-node-tag',
        own ? 'owned' : '',
        eq ? 'equipped' : '',
        isSel ? 'selected' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const tagText = own ? label : `${label} · ${def.cost} SP`;
      return `
        <div class="ygg-node-wrap" data-ygg-node="${shortKey}" style="left:${sx - 70}px;top:${sy - 38}px;">
          <button type="button" class="ygg-node-btn" data-ygg-pick="${id}" aria-label="${label}">
            <svg width="32" height="32" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true">
              <path d="${ICON_PATHS[shortKey]}" fill="#fff"></path>
            </svg>
          </button>
          <div class="${tagClass}">${tagText}</div>
        </div>
      `;
    }).join('');

    const slotIndices = this.maxSlots >= 4 ? [0, 1, 2, 3] : [0, 1, 2];
    const loadoutBarHtml = slotIndices
      .map((i) => {
        const eqId = this.state.equippedSkills[i];
        const eqDef = eqId ? BRAWL_SKILLS[eqId] : null;
        const isSelEq = eqId === this.selectedSkill;
        const cls = ['ygg-loadout-pill', eqDef ? 'filled' : 'empty', isSelEq ? 'active' : '']
          .filter(Boolean)
          .join(' ');
        return `<button type="button" class="${cls}" data-ygg-slot-pick="${eqId ?? ''}" ${eqId ? '' : 'disabled'} aria-label="Slot ${i + 1}: ${eqDef ? eqDef.shortName : 'Empty'}">
          <span class="ygg-lp-num">${i + 1}</span>
          <span class="ygg-lp-name">${eqDef ? eqDef.shortName : 'EMPTY'}</span>
        </button>`;
      })
      .join('');

    const curLvl = this.skillLevels[this.selectedSkill] ?? 1;
    const mults = getSkillLevelMultipliers(curLvl);
    const upCost = getSkillUpgradeCost(curLvl);
    const matTheme = SKILL_MATERIAL_THEME[this.selectedSkill];
    const matName = ARENA_MATERIALS[matTheme].name;
    const haveMat =
      !upCost.materialGrade || !this.materials
        ? true
        : (this.materials[matTheme]?.[upCost.materialGrade] ?? 0) >= upCost.materialCount;
    const canUpgrade =
      curLvl < MAX_SKILL_LEVEL &&
      this.state.skillPoints >= upCost.sp &&
      this.coins >= upCost.coins &&
      haveMat;
    const upgradeBlockHtml =
      curLvl >= MAX_SKILL_LEVEL
        ? `<div class="ygg-upg-max">MAX LEVEL (LV 10)</div>`
        : `<button type="button" class="ygg-upg-btn" id="ygg-upgrade-btn" ${canUpgrade ? '' : 'disabled'}>
            Upgrade LV ${curLvl + 1} · ${upCost.sp} SP · ${upCost.coins} C${
              upCost.materialGrade ? ` · ${upCost.materialCount} ${upCost.materialGrade.toUpperCase()} ${matName}` : ''
            }
          </button>`;

    const actionBlockHtml = !hasSel
      ? `
        ${!reqMet && selDef.requires ? `<div class="ygg-detail-req">Requires ${BRAWL_SKILLS[selDef.requires].name}</div>` : ''}
        <button type="button" class="ygg-gold-btn" id="ygg-unlock-btn" ${
          !reqMet || this.state.skillPoints < selDef.cost ? 'disabled' : ''
        }>Unlock</button>
      `
      : selSlotIdx >= 0
        ? `<button type="button" class="ygg-unequip-btn" id="ygg-unequip-btn">Unequip</button>`
        : `<button type="button" class="ygg-gold-btn" id="ygg-equip-btn">Equip</button>`;

    const feedbackHtml = this.feedbackMsg
      ? `<div class="ygg-feedback ${this.feedbackTone}" role="status">${this.feedbackMsg}</div>`
      : '';

    const stampLabel = !hasSel
      ? `${selDef.cost} SP`
      : selSlotIdx >= 0
        ? `SLOT ${selSlotIdx + 1}`
        : 'OWNED';

    this.uiEl.innerHTML = `<div class="ygg-ui-root">${nodesHtml}</div>`;

    const hudHtml = `
      <h1 class="ygg-ui-title">Skill tree</h1>
      <div class="ygg-eco-pill" aria-label="Skill Points, Level, and Coins">
        <span><strong>${this.state.skillPoints}</strong> SP</span>
        <span>·</span>
        <span>LV ${this.level}</span>
        <span>·</span>
        <span><strong>${this.coins.toLocaleString()}</strong> COINS</span>
      </div>
      <button type="button" class="ygg-leave-btn" id="btn-ygg-close">Leave</button>
      <div class="ygg-detail-card">
        <div class="ygg-loadout-bar" aria-label="Equipped skill slots">${loadoutBarHtml}</div>
        <div class="ygg-pc-head">
          <h2 class="ygg-detail-title">${selDef.name}</h2>
          <span class="ygg-pc-stamp">LV ${curLvl} · ${stampLabel}</span>
        </div>
        <div class="ygg-preview-wrap">
          <video class="ygg-preview-video" src="./skill-previews/${this.selectedSkill}.mp4" autoplay loop muted playsinline preload="metadata"></video>
          <span class="ygg-preview-badge">LIVE GAMEPLAY</span>
        </div>
        <p class="ygg-detail-desc">${selDef.description}</p>
        <div class="ygg-pc-stats">
          <div class="ygg-pc-stat">
            <div class="ygg-pc-stat-lbl">COOLDOWN</div>
            <div class="ygg-pc-stat-val">${(selDef.cooldownSec * mults.cdMult).toFixed(1)}s</div>
          </div>
          <div class="ygg-pc-stat">
            <div class="ygg-pc-stat-lbl">POWER</div>
            <div class="ygg-pc-stat-val">+${Math.round((mults.powerMult - 1) * 100)}%</div>
          </div>
        </div>
        ${actionBlockHtml}
        ${upgradeBlockHtml}
        ${feedbackHtml}
      </div>
    `;

    const hudTarget = this.hudEl ?? this.uiEl;
    this.stopPreviewVideos();
    if (this.hudEl) {
      this.hudEl.innerHTML = hudHtml;
    } else {
      this.uiEl.innerHTML = `<div class="ygg-ui-root">${nodesHtml}${hudHtml}</div>`;
    }

    this.uiEl.querySelectorAll<HTMLButtonElement>('[data-ygg-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedSkill = btn.getAttribute('data-ygg-pick') as BrawlSkillId;
        this.renderUi();
      });
    });
    hudTarget.querySelector('#btn-ygg-close')?.addEventListener('click', () => this.close());
    hudTarget.querySelectorAll<HTMLButtonElement>('[data-ygg-slot-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pick = btn.getAttribute('data-ygg-slot-pick') as BrawlSkillId | '';
        if (!pick || !BRAWL_SKILLS[pick]) return;
        this.selectedSkill = pick;
        this.renderUi();
      });
    });
    hudTarget.querySelector('#ygg-unlock-btn')?.addEventListener('click', () => {
      void this.unlockSkill(this.selectedSkill);
    });
    hudTarget.querySelector('#ygg-equip-btn')?.addEventListener('click', () => {
      void this.equipSkill(this.selectedSkill);
    });
    hudTarget.querySelector('#ygg-unequip-btn')?.addEventListener('click', () => {
      void this.unequipSkill(this.selectedSkill);
    });
    hudTarget.querySelector('#ygg-upgrade-btn')?.addEventListener('click', () => {
      void this.upgradeSkill(this.selectedSkill);
    });
  }
}
