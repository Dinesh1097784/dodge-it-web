import * as THREE from 'three';
import { BRAWL_RING_RADII, BRAWL_WEAPONS, YGGDRASIL_THEMES } from '@shared/brawlConstants';
import type { BrawlSnapshot, ThemeKey } from '@shared/types';
import { wsClient } from '../net/wsClient';

function createOctagonRingShape(outerR: number, innerR: number): THREE.Shape {
  const shape = new THREE.Shape();
  const sides = 8;
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  if (innerR > 0.05) {
    const hole = new THREE.Path();
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
      const x = Math.cos(a) * innerR;
      const y = Math.sin(a) * innerR;
      if (i === 0) hole.moveTo(x, y);
      else hole.lineTo(x, y);
    }
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

export class BrawlThreeRuntime {
  private container: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private ringMeshes: THREE.Mesh[] = [];
  private actorMeshes = new Map<string, { group: THREE.Group; aura: THREE.Mesh; shadow: THREE.Mesh }>();
  private pickupMeshes = new Map<number, THREE.Group>();
  private projMeshes = new Map<number, THREE.Mesh>();
  private hazardMeshes = new Map<number, THREE.Mesh>();

  private active = false;
  private theme: ThemeKey = 'slate';
  private localPlayerId = '';
  private latestSnap: BrawlSnapshot | null = null;
  private rafId: number | null = null;
  private inputTimer: ReturnType<typeof setInterval> | null = null;

  private keys = new Set<string>();
  private pendingDash = false;
  private pendingJump = false;
  private pendingFire = false;
  private pendingSkillSlot: 0 | 1 | 2 | null = null;
  private inputSeq = 0;

  private boundKeyDown = (e: KeyboardEvent) => this.onKeyDown(e);
  private boundKeyUp = (e: KeyboardEvent) => this.onKeyUp(e);
  private boundMouseDown = (e: MouseEvent) => this.onMouseDown(e);
  private boundResize = () => this.onResize();

  start(opts: { theme: ThemeKey; localPlayerId: string }): void {
    this.stop();
    this.active = true;
    this.theme = opts.theme;
    this.localPlayerId = opts.localPlayerId;
    this.latestSnap = null;
    this.keys.clear();

    this.container = document.getElementById('brawl-canvas-container');
    if (!this.container) return;
    this.container.style.display = 'block';
    this.container.innerHTML = '';

    const w = window.innerWidth;
    const h = window.innerHeight;
    const spec = YGGDRASIL_THEMES[this.theme];

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(spec.bgTop);
    this.scene.fog = new THREE.Fog(spec.bgMid, 24, 58);

    this.camera = new THREE.PerspectiveCamera(42, w / Math.max(1, h), 0.1, 120);
    this.camera.position.set(0, 21.5, 19.5);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.container.appendChild(this.renderer.domElement);

    // Lighting matching DODGE IT voxel clarity
    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 0.9);
    this.scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 0.85);
    dir.position.set(14, 24, 12);
    this.scene.add(dir);

    // 4 Octagonal Collapsing Arena Rings (crisp high-contrast palettes matching DODGE IT arenas)
    const ARENA_RING_PALETTES: Record<ThemeKey, [string, string, string, string]> = {
      slate: ['#1e293b', '#172033', '#0f172a', '#26344d'],
      forest: ['#b08968', '#9c7554', '#2d6a4f', '#1b4332'],
      sunset: ['#f59e0b', '#d97706', '#9a3412', '#7c2d12'],
      office: ['#475569', '#334155', '#1e293b', '#64748b'],
      city: ['#2e1065', '#3b0764', '#1e1b4b', '#4c1d95'],
    };
    const ringColors = ARENA_RING_PALETTES[this.theme] || [spec.leafDark, spec.leafMid, spec.barkLight, spec.barkDark];
    this.ringMeshes = BRAWL_RING_RADII.map((outerR, idx) => {
      const innerR = idx === 0 ? 0 : BRAWL_RING_RADII[idx - 1];
      const geo = new THREE.ExtrudeGeometry(createOctagonRingShape(outerR, innerR), {
        depth: 0.9,
        bevelEnabled: false,
      });
      geo.rotateX(Math.PI / 2);
      const mat = new THREE.MeshStandardMaterial({
        color: ringColors[idx],
        roughness: 0.78,
        metalness: 0.06,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 0;

      // Thin accent edge outline around each collapsing ring so ring boundaries pop
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo, 22),
        new THREE.LineBasicMaterial({ color: spec.accent, transparent: true, opacity: 0.42 }),
      );
      mesh.add(edges);

      this.scene!.add(mesh);
      return mesh;
    });

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('mousedown', this.boundMouseDown);
    window.addEventListener('resize', this.boundResize);

    // Stream player inputs at 25 Hz
    this.inputTimer = setInterval(() => this.sendInput(), 40);
    this.rafId = requestAnimationFrame(() => this.loop());
  }

  stop(): void {
    this.active = false;
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('mousedown', this.boundMouseDown);
    window.removeEventListener('resize', this.boundResize);

    if (this.inputTimer !== null) {
      clearInterval(this.inputTimer);
      this.inputTimer = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    this.actorMeshes.clear();
    this.pickupMeshes.clear();
    this.projMeshes.clear();
    this.hazardMeshes.clear();
    this.ringMeshes = [];
    this.scene = null;
    this.camera = null;
    if (this.container) {
      this.container.innerHTML = '';
      this.container.style.display = 'none';
    }
  }

  applySnapshot(snap: BrawlSnapshot): void {
    this.latestSnap = snap;
  }

  private onResize(): void {
    if (!this.renderer || !this.camera) return;
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (!this.active) return;
    const code = e.code;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
      e.preventDefault();
    }
    this.keys.add(code);
    if (code === 'KeyQ') this.pendingDash = true;
    if (code === 'Space') this.pendingJump = true;
    if (code === 'KeyE') this.pendingFire = true;
    if (code === 'Digit1') this.pendingSkillSlot = 0;
    if (code === 'Digit2') this.pendingSkillSlot = 1;
    if (code === 'Digit3') this.pendingSkillSlot = 2;
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private onMouseDown(e: MouseEvent): void {
    if (!this.active || e.button !== 0) return;
    this.pendingFire = true;
  }

  private sendInput(): void {
    if (!this.active) return;
    let mx = 0;
    let mz = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;

    wsClient.sendNow({
      type: 'brawl_input',
      moveX: mx,
      moveZ: mz,
      aimX: mx,
      aimZ: mz,
      dash: this.pendingDash,
      jump: this.pendingJump,
      fire: this.pendingFire,
      skillSlot: this.pendingSkillSlot,
      seq: ++this.inputSeq,
    });
    this.pendingDash = false;
    this.pendingJump = false;
    this.pendingFire = false;
    this.pendingSkillSlot = null;
  }

  private createVoxelCharacter(colorHex: string): {
    group: THREE.Group;
    aura: THREE.Mesh;
    shadow: THREE.Mesh;
  } {
    const group = new THREE.Group();
    const matBody = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.45 });
    const matHead = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    const matEye = new THREE.MeshBasicMaterial({ color: 0x0f172a });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.84, 0.6), matBody);
    body.position.y = 0.52;
    group.add(body);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.62, 0.64), matHead);
    head.position.y = 1.24;
    group.add(head);

    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.08), matEye);
    eyeL.position.set(-0.15, 1.26, 0.32);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.15;
    group.add(eyeL, eyeR);

    const aura = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.86, 20),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }),
    );
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.06;
    aura.visible = false;
    group.add(aura);

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 14),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;

    return { group, aura, shadow };
  }

  private loop(): void {
    if (!this.active || !this.renderer || !this.scene || !this.camera) return;
    const snap = this.latestSnap;
    const nowSec = performance.now() / 1000;

    if (snap) {
      // Rings
      snap.rings.forEach((r, idx) => {
        const mesh = this.ringMeshes[idx];
        if (!mesh) return;
        mesh.position.y = r.y;
        mesh.visible = r.state !== 'gone';
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (r.state === 'warn') {
          mat.emissive.setHex(Math.sin(nowSec * 14) > 0 ? 0xef4444 : 0x000000);
          mat.emissiveIntensity = 0.5;
        } else {
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
        }
      });

      // Actors
      const seenActors = new Set<string>();
      for (const a of snap.actors) {
        seenActors.add(a.id);
        let entry = this.actorMeshes.get(a.id);
        if (!entry) {
          entry = this.createVoxelCharacter(a.color);
          this.scene.add(entry.group);
          this.scene.add(entry.shadow);
          this.actorMeshes.set(a.id, entry);
        }
        entry.group.visible = a.alive;
        entry.shadow.visible = a.alive && !a.falling;
        entry.group.position.set(a.x, a.y, a.z);
        entry.group.rotation.y = a.rotY;
        entry.shadow.position.set(a.x, 0.04, a.z);

        const showAura = a.slateBuffTimer > 0 || a.anchored || a.reflecting || a.id === this.localPlayerId;
        entry.aura.visible = showAura;
        if (showAura) {
          const mat = entry.aura.material as THREE.MeshBasicMaterial;
          mat.color.setHex(
            a.slateBuffTimer > 0
              ? 0xfacc15
              : a.reflecting
                ? 0xa78bfa
                : a.anchored
                  ? 0xf97316
                  : 0x22d3ee,
          );
        }
      }

      // Floor pickups
      const seenPickups = new Set<number>();
      for (const p of snap.pickups) {
        seenPickups.add(p.id);
        let g = this.pickupMeshes.get(p.id);
        if (!g) {
          g = new THREE.Group();
          const def = BRAWL_WEAPONS[p.weapon];
          const crate = new THREE.Mesh(
            new THREE.BoxGeometry(0.85, 0.85, 0.85),
            new THREE.MeshStandardMaterial({
              color: def.color,
              emissive: def.color,
              emissiveIntensity: 0.35,
            }),
          );
          g.add(crate);
          this.scene.add(g);
          this.pickupMeshes.set(p.id, g);
        }
        g.position.set(p.x, 0.65 + Math.sin(nowSec * 4 + p.id) * 0.16, p.z);
        g.rotation.y = nowSec * 1.8 + p.id;
      }
      for (const [id, g] of this.pickupMeshes.entries()) {
        if (!seenPickups.has(id)) {
          this.scene.remove(g);
          this.pickupMeshes.delete(id);
        }
      }

      // Projectiles
      const seenProj = new Set<number>();
      for (const p of snap.projectiles) {
        seenProj.add(p.id);
        let m = this.projMeshes.get(p.id);
        if (!m) {
          const geo =
            p.kind === 'fire_wave'
              ? new THREE.BoxGeometry(1.8, 0.55, 0.6)
              : new THREE.SphereGeometry(p.radius, 10, 10);
          m = new THREE.Mesh(
            geo,
            new THREE.MeshBasicMaterial({ color: p.color }),
          );
          this.scene.add(m);
          this.projMeshes.set(p.id, m);
        }
        m.position.set(p.x, p.y, p.z);
      }
      for (const [id, m] of this.projMeshes.entries()) {
        if (!seenProj.has(id)) {
          this.scene.remove(m);
          this.projMeshes.delete(id);
        }
      }

      // Hazards
      const seenHaz = new Set<number>();
      for (const h of snap.hazards) {
        seenHaz.add(h.id);
        let m = this.hazardMeshes.get(h.id);
        if (!m) {
          const color =
            h.kind === 'tile_pit'
              ? 0x05050a
              : h.kind === 'pinball_pad'
                ? 0x4ade80
                : h.kind === 'gravity_well'
                  ? 0x818cf8
                  : h.kind === 'ice_wedge'
                    ? 0x7dd3fc
                    : h.kind === 'bumper_drone'
                      ? 0x22d3ee
                      : h.kind === 'mega_graze_core'
                        ? 0xfacc15
                        : h.kind === 'decoy'
                          ? 0x4ade80
                          : 0xfb923c;
          const geo =
            h.kind === 'bumper_drone' || h.kind === 'mega_graze_core' || h.kind === 'decoy'
              ? new THREE.OctahedronGeometry(h.radius * 0.8)
              : new THREE.CylinderGeometry(h.radius, h.radius, 0.14, 16);
          m = new THREE.Mesh(
            geo,
            new THREE.MeshBasicMaterial({
              color,
              transparent: h.kind !== 'tile_pit',
              opacity: h.kind === 'shockwave' ? 0.55 : h.kind === 'tile_pit' ? 0.96 : 0.72,
            }),
          );
          this.scene.add(m);
          this.hazardMeshes.set(h.id, m);
        }
        m.position.set(
          h.x,
          h.kind === 'bumper_drone' || h.kind === 'mega_graze_core' || h.kind === 'decoy'
            ? 0.85 + Math.sin(nowSec * 5) * 0.18
            : 0.08,
          h.z,
        );
      }
      for (const [id, m] of this.hazardMeshes.entries()) {
        if (!seenHaz.has(id)) {
          this.scene.remove(m);
          this.hazardMeshes.delete(id);
        }
      }

      // Soft camera drift tracking local player
      const me = snap.actors.find((a) => a.id === this.localPlayerId);
      if (me && me.alive) {
        const tx = me.x * 0.25;
        const tz = me.z * 0.25;
        this.camera.position.x += (tx - this.camera.position.x) * 0.08;
        this.camera.position.z += (19.5 + tz - this.camera.position.z) * 0.08;
        this.camera.lookAt(tx * 0.5, 0, tz * 0.5);
      }
    }

    this.renderer.render(this.scene, this.camera);
    this.rafId = requestAnimationFrame(() => this.loop());
  }
}
