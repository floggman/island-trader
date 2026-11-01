import * as THREE from 'three';
import { Board, Hex, hexToPixel, ResourceType } from '../core';
import {
  TERRAIN_COLORS,
  diceFaceTexture,
  iconTexture,
  portLabelTexture,
  sandTexture,
  skyGradientTexture,
  terrainTexture,
  tokenTexture,
} from './textures';
import { RES_ICON } from '../ui/resLabels';
import { createOcean, updateOcean } from './water';

const HEX_R = 1;
const HEX_H = 0.35;
const BEVEL = 0.06;
/** Actual height of the tile top surface incl. bevel */
const TILE_TOP = HEX_H + BEVEL;
/** Resting height of dice on a hex tile */
const DICE_REST_Y = TILE_TOP + 0.3;

function hexShape(radius = HEX_R): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i + 30);
    const x = radius * Math.cos(a);
    const y = radius * Math.sin(a);
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

interface HexEntry {
  mesh: THREE.Mesh;
  baseY: number;
}

const MARKER_GREEN = 0x55dd77;
/** Circle/cylinder cap UVs are rotated 90° vs. canvas text upright. */
const FLAT_TEX_YAW = Math.PI / 2;

function diceFaceQuat(face: number): THREE.Quaternion {
  const e = new THREE.Euler(0, 0, 0, 'XYZ');
  if (face === 6) e.set(Math.PI, 0, 0);
  else if (face === 2) e.set(-Math.PI / 2, 0, 0);
  else if (face === 5) e.set(Math.PI / 2, 0, 0);
  else if (face === 3) e.set(0, 0, Math.PI / 2);
  else if (face === 4) e.set(0, 0, -Math.PI / 2);
  else e.set(0, 0, 0);
  return new THREE.Quaternion().setFromEuler(e);
}

interface DiceAnimItem {
  mesh: THREE.Mesh;
  from: THREE.Quaternion;
  to: THREE.Quaternion;
  x: number;
  z: number;
  dur: number;
}

const PORT_RIM: Record<ResourceType | 'generic', number> = {
  wood: 0x2d6a4f,
  brick: 0xb2533a,
  sheep: 0x7a9e4a,
  wheat: 0xd4a017,
  ore: 0x6d7a90,
  generic: 0xc9a227,
};

export class BoardView {
  readonly group = new THREE.Group();
  private hexEntries: HexEntry[] = [];
  private disposables: Array<{ dispose(): void }> = [];
  private water: THREE.Mesh | null = null;
  private dyn = new THREE.Group();
  private markers = new THREE.Group();
  readonly seaLevel = -0.12;
  private clouds: Array<{ group: THREE.Group; bx: number; bz: number; ph: number }> = [];
  diceFx: {
    group: THREE.Group;
    meshes: THREE.Mesh[];
    anim: { born: number; items: DiceAnimItem[] } | null;
  } | null = null;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.group.add(this.dyn);
    this.group.add(this.markers);
  }

  initDice(): void {
    if (this.diceFx) return;
    const group = new THREE.Group();
    const mats = [3, 4, 1, 6, 2, 5].map((face) => {
      const map = diceFaceTexture(face);
      this.track(map);
      return this.track(new THREE.MeshStandardMaterial({
        color: 0xf3f3e4,
        map,
        roughness: 0.38,
        metalness: 0.04,
      }));
    });
    const geo = this.track(new THREE.BoxGeometry(0.52, 0.52, 0.52));
    const meshes: THREE.Mesh[] = [];
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(geo, mats);
      mesh.castShadow = true;
      mesh.scale.setScalar(1.15);
      mesh.position.set(i === 0 ? -0.55 : 0.55, DICE_REST_Y, 0);
      group.add(mesh);
      meshes.push(mesh);
    }

    group.visible = false;
    this.group.add(group);
    this.diceFx = { group, meshes, anim: null };
  }

  rollDice(d1: number, d2: number): void {
    this.initDice();
    const fx = this.diceFx!;
    fx.group.visible = true;
    fx.anim = {
      born: performance.now(),
      items: fx.meshes.map((mesh, i) => {
        const to = diceFaceQuat(i === 0 ? d1 : d2);
        const from = new THREE.Quaternion().setFromEuler(new THREE.Euler(
          (Math.random() * 2 + 2) * Math.PI,
          (Math.random() * 2 + 1) * Math.PI,
          Math.random() * Math.PI,
          'XYZ',
        ));
        mesh.position.set(
          (i === 0 ? -0.55 : 0.55) + (Math.random() - 0.5) * 0.12,
          TILE_TOP + 2.6,
          (Math.random() - 0.5) * 0.2,
        );
        mesh.quaternion.copy(from);
        return { mesh, from: from.clone(), to, x: mesh.position.x, z: mesh.position.z, dur: 1250 + i * 160 };
      }),
    };
  }

  updateDice(now: number): void {
    const fx = this.diceFx;
    if (!fx?.anim) return;
    let done = true;
    for (const item of fx.anim.items) {
      const t = Math.min(1, Math.max(0, (now - fx.anim.born) / item.dur));
      const eased = 1 - Math.pow(1 - t, 3);
      item.mesh.quaternion.copy(item.from).slerp(item.to, eased);
      const restY = DICE_REST_Y;
      const bounce = (1 - t) * (1 - t) * 2.55 + Math.sin(t * Math.PI) * 0.22 * (t < 0.9 ? 1 : 0);
      item.mesh.position.set(item.x, restY + bounce, item.z);
      if (t < 1) done = false;
    }
    if (done) {
      fx.anim = null;
      fx.group.visible = false;
    }
  }

  build(board: Board): void {
    this.clear();
    this.addIslandFrame(board);

    const shape = hexShape();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: HEX_H,
      bevelEnabled: true,
      bevelSize: 0.03,
      bevelThickness: 0.035,
      bevelSegments: 2,
    });
    geo.rotateX(-Math.PI / 2);
    this.disposables.push(geo);

    const sideMat = this.track(new THREE.MeshStandardMaterial({
      color: 0xc4a574,
      roughness: 0.9,
      metalness: 0,
    }));
    const bottomMat = this.track(new THREE.MeshStandardMaterial({ color: 0x9a7a52, roughness: 1 }));

    for (const hex of Object.values(board.hexes)) {
      const topMat = this.track(new THREE.MeshStandardMaterial({
        color: TERRAIN_COLORS[hex.terrain],
        roughness: 0.78,
        metalness: 0.02,
      }));
      const mesh = new THREE.Mesh(geo, [sideMat, topMat, bottomMat]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.scale.set(1.003, 1, 1.003);
      const { x, y } = hexToPixel(hex.coord);
      const delay = Math.hypot(x, y) * 90;
      mesh.position.set(x, this.seaLevel - 3, y);
      mesh.userData.hex = hex;
      this.group.add(mesh);
      this.hexEntries.push({ mesh, baseY: 0 });
      mesh.userData.spawnDelay = delay;

      this.addTerrainOverlay(mesh, hex);
      if (hex.terrain !== 'desert' && hex.numberToken !== null) {
        this.addToken(mesh, hex);
      }
    }

    for (const port of board.ports) {
      this.addPort(port.vertices[0], port.vertices[1], port.ratio, port.resource, port.id);
    }
  }

  /** Detailed resource illustration lying flat on the tile (slightly below the number token) */
  private addTerrainOverlay(parent: THREE.Mesh, hex: Hex): void {
    const tex = terrainTexture(hex.terrain);
    if (!tex) return;
    const geo = new THREE.CircleGeometry(HEX_R * 0.97, 6);
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(Math.PI / 6);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, roughness: 0.62, metalness: 0 });
    this.disposables.push(geo, mat);
    const plane = new THREE.Mesh(geo, mat);
    plane.position.set(0, TILE_TOP + 0.004, 0);
    plane.renderOrder = 1;
    parent.add(plane);
  }

  private addToken(parent: THREE.Mesh, hex: Hex): void {
    const n = hex.numberToken!;
    const red = n === 6 || n === 8;
    const tex = this.track(tokenTexture(n));
    const top = this.track(new THREE.MeshStandardMaterial({
      map: tex,
      color: 0xffffff,
      roughness: 0.32,
      metalness: 0.08,
    }));
    const side = this.track(new THREE.MeshStandardMaterial({
      color: red ? 0x8b1818 : 0xd4c4a0,
      roughness: 0.4,
      metalness: 0.12,
    }));
    const bot = this.track(new THREE.MeshStandardMaterial({ color: 0xb8a888, roughness: 0.55 }));
    const geo = this.track(new THREE.CylinderGeometry(0.3, 0.3, 0.055, 32));
    const chip = new THREE.Mesh(geo, [side, top, bot]);
    chip.position.set(0, TILE_TOP + 0.042, 0);
    chip.rotation.y = FLAT_TEX_YAW;
    chip.castShadow = true;
    parent.add(chip);
  }

  private addPort(
    vA: string,
    vB: string,
    ratio: number,
    resource: ResourceType | null,
    id: number
  ): void {
    const pa = vA.split('_').map(Number);
    const pb = vB.split('_').map(Number);
    const ax = pa[0];
    const az = pa[1];
    const bx = pb[0];
    const bz = pb[1];
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    let nx = -dz / len;
    let nz = dx / len;
    if (nx * mx + nz * mz < 0) {
      nx = -nx;
      nz = -nz;
    }
    // Dock sits in the water, just past the beach, piers connect both coastal vertices
    const dockX = mx + nx * 1.28;
    const dockZ = mz + nz * 1.28;
    const y = this.seaLevel + 0.1;
    const wood = this.track(new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.88 }));
    const woodDark = this.track(new THREE.MeshStandardMaterial({ color: 0x4a2f18, roughness: 0.9 }));
    const rimHex = PORT_RIM[resource ?? 'generic'];

    this.addPier(ax + nx * 0.08, az + nz * 0.08, dockX, dockZ, y, wood);
    this.addPier(bx + nx * 0.08, bz + nz * 0.08, dockX, dockZ, y, wood);
    this.addPier(ax, az, bx, bz, TILE_TOP + 0.03, woodDark, 0.1, 0.07);

    for (const [px, pz] of [
      [ax, az],
      [bx, bz],
    ] as const) {
      const postX = px + nx * 0.12;
      const postZ = pz + nz * 0.12;
      const post = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.07, 0.09, 0.42, 8)), woodDark);
      post.position.set(postX, TILE_TOP + 0.12, postZ);
      post.castShadow = true;
      this.group.add(post);
      const cap = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 10)),
        this.track(new THREE.MeshStandardMaterial({ color: rimHex, roughness: 0.45, metalness: 0.15 })),
      );
      cap.position.set(postX, TILE_TOP + 0.34, postZ);
      this.group.add(cap);
    }

    const deck = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.4, 0.44, 0.1, 12)), wood);
    deck.position.set(dockX, y + 0.06, dockZ);
    deck.castShadow = true;
    this.group.add(deck);

    const labelTex = this.track(portLabelTexture(
      ratio,
      resource ? RES_ICON[resource] : null,
      `#${rimHex.toString(16).padStart(6, '0')}`,
    ));
    const top = this.track(new THREE.MeshStandardMaterial({
      map: labelTex,
      color: 0xffffff,
      roughness: 0.32,
      metalness: 0.08,
    }));
    const side = this.track(new THREE.MeshStandardMaterial({
      color: rimHex,
      roughness: 0.4,
      metalness: 0.12,
    }));
    const bot = this.track(new THREE.MeshStandardMaterial({ color: 0xc4b496, roughness: 0.55 }));
    const chip = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 32)), [side, top, bot]);
    chip.position.set(dockX, y + 0.14, dockZ);
    chip.rotation.y = FLAT_TEX_YAW;
    chip.castShadow = true;
    chip.userData.portId = id;
    this.group.add(chip);
  }

  private addPier(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    y: number,
    mat: THREE.Material,
    width = 0.13,
    height = 0.08,
  ): void {
    const dx = bx - ax;
    const dz = bz - az;
    const length = Math.hypot(dx, dz) || 0.01;
    const geo = this.track(new THREE.BoxGeometry(width, height, length));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((ax + bx) / 2, y, (az + bz) / 2);
    mesh.lookAt(bx, y, bz);
    mesh.castShadow = true;
    this.group.add(mesh);
  }

  private addIslandFrame(board: Board): void {
    const sandMap = this.track(sandTexture());
    sandMap.wrapS = sandMap.wrapT = THREE.RepeatWrapping;
    sandMap.repeat.set(2, 2);
    const sandMat = this.track(new THREE.MeshStandardMaterial({
      color: 0xe6d0a0,
      map: sandMap,
      roughness: 0.95,
      metalness: 0,
    }));
    const sandGeo = this.track(new THREE.ExtrudeGeometry(hexShape(HEX_R * 1.11), {
      depth: 0.16,
      bevelEnabled: true,
      bevelSize: 0.04,
      bevelThickness: 0.03,
      bevelSegments: 2,
    }));
    sandGeo.rotateX(-Math.PI / 2);

    const foamMat = this.track(new THREE.MeshBasicMaterial({
      color: 0xf3fbfd,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }));
    const foamGeo = this.track(new THREE.CircleGeometry(HEX_R * 1.16, 6));
    foamGeo.rotateX(-Math.PI / 2);
    foamGeo.rotateY(Math.PI / 6);

    for (const hex of Object.values(board.hexes)) {
      const { x, y } = hexToPixel(hex.coord);
      const sand = new THREE.Mesh(sandGeo, sandMat);
      sand.position.set(x, this.seaLevel - 0.02, y);
      sand.receiveShadow = true;
      this.group.add(sand);

      const foam = new THREE.Mesh(foamGeo, foamMat);
      foam.position.set(x, this.seaLevel + 0.04, y);
      foam.renderOrder = 1;
      this.group.add(foam);
    }

    const rockMat = this.track(new THREE.MeshStandardMaterial({ color: 0x8a8378, roughness: 0.92 }));
    const rockGeo = this.track(new THREE.IcosahedronGeometry(0.1, 0));
    const corners = [
      { q: 2, r: 0 }, { q: -2, r: 0 }, { q: 0, r: 2 },
      { q: 0, r: -2 }, { q: 2, r: -2 }, { q: -2, r: 2 },
    ];
    corners.forEach((c, i) => {
      const p = hexToPixel(c);
      const len = Math.hypot(p.x, p.y) || 1;
      const r = len + 0.95;
      const rock = new THREE.Mesh(rockGeo, rockMat);
      rock.position.set((p.x / len) * r, this.seaLevel + 0.1, (p.y / len) * r);
      rock.scale.set(0.8 + (i % 3) * 0.18, 0.45 + (i % 2) * 0.15, 0.85);
      rock.rotation.set(0.2 * i, 0.4 * i, 0.1 * i);
      rock.castShadow = true;
      this.group.add(rock);
    });
  }

  buildWater(scene: THREE.Scene): void {
    const water = createOcean(this.seaLevel);
    scene.add(water);
    this.water = water;
  }

  animateWater(t: number): void {
    if (!this.water) return;
    updateOcean(this.water, t);
  }

  buildSkyDecor(scene: THREE.Scene): void {
    const skyMap = skyGradientTexture();
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(90, 32, 20),
      new THREE.MeshBasicMaterial({
        map: skyMap,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
      }),
    );
    sky.renderOrder = -10;
    scene.add(sky);

    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xf4f7fb,
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: 0.82,
    });
    const puffGeo = new THREE.SphereGeometry(1, 10, 8);
    const spots: Array<[number, number, number, number]> = [
      [-18, 14, -12, 1.1],
      [16, 13.5, -18, 0.9],
      [4, 15, 20, 1.2],
      [-22, 12.5, 8, 0.8],
      [22, 14.5, 6, 1],
    ];
    this.clouds = [];
    for (const [x, y, z, s] of spots) {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      for (const [dx, dy, dz, sc] of [
        [0, 0, 0, 1.4],
        [1.3, 0.1, 0.2, 1],
        [-1.1, 0.05, -0.3, 0.9],
        [0.4, 0.25, 0.8, 0.75],
      ] as const) {
        const puff = new THREE.Mesh(puffGeo, cloudMat);
        puff.position.set(dx * s, dy * s, dz * s);
        puff.scale.set(sc * s * 1.6, sc * s * 0.55, sc * s * 1.1);
        g.add(puff);
      }
      scene.add(g);
      this.clouds.push({ group: g, bx: x, bz: z, ph: Math.hypot(x, z) * 0.1 });
    }

    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(1.6, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff2c4, fog: false, depthWrite: false }),
    );
    sun.position.set(28, 32, 16);
    scene.add(sun);
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(3.4, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0xffe8a0,
        transparent: true,
        opacity: 0.22,
        fog: false,
        depthWrite: false,
      }),
    );
    glow.position.copy(sun.position);
    scene.add(glow);
  }

  updateDecor(t: number): void {
    for (const c of this.clouds) {
      c.group.position.x = c.bx + Math.sin(t * 0.07 + c.ph) * 1.8;
      c.group.position.z = c.bz + Math.cos(t * 0.05 + c.ph) * 1.2;
    }
    const pulse = 0.94 + Math.sin(t * 3.4) * 0.09;
    for (const child of this.markers.children) {
      if (!child.userData.pulse) continue;
      child.scale.setScalar(pulse);
    }
  }

  /** Staggered rise-in animation; returns false while finished */
  updateSpawn(elapsed: number): boolean {
    let animating = false;
    for (const entry of this.hexEntries) {
      const { mesh, baseY } = entry;
      const delay = mesh.userData.spawnDelay as number;
      const p = Math.min(Math.max((elapsed - delay) / 650, 0), 1);
      const eased = 1 - Math.pow(1 - p, 3);
      mesh.position.y = baseY - 3 * (1 - eased);
      if (p < 1) animating = true;
    }
    return animating;
  }

  hover(hexMesh: THREE.Mesh | null): void {
    for (const { mesh, baseY } of this.hexEntries) {
      if (mesh.position.y < baseY - 0.04) continue;
      const target = baseY + (mesh === hexMesh ? 0.08 : 0);
      mesh.position.y += (target - mesh.position.y) * 0.22;
    }
  }

  get hexes(): THREE.Mesh[] {
    return this.hexEntries.map((e) => e.mesh);
  }

  // Keep placement markers in sync... (see main.ts)
  private floaters: Array<{
    sprite: THREE.Sprite;
    mat: THREE.SpriteMaterial;
    born: number;
    base: THREE.Vector3;
    offset: number;
  }> = [];

  private blockFx: Array<{
    ring: THREE.Mesh;
    ringMat: THREE.MeshBasicMaterial;
    ringGeo: THREE.BufferGeometry;
    sprite: THREE.Sprite;
    spriteMat: THREE.SpriteMaterial;
    born: number;
    baseY: number;
  }> = [];

  /** Spawns rising resource icons above hexes; items are world-space x/z with emoji + count */
  spawnResourceFloaters(items: Array<{ x: number; y: number; icon: string; slot: number }>): void {
    const born = performance.now();
    for (const item of items) {
      const tex = iconTexture(item.icon);
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.set(0.85, 0.85, 1);
      sprite.renderOrder = 50;
      const base = new THREE.Vector3(item.x + item.slot * 0.55 - 0.27, TILE_TOP + 0.9, item.y);
      sprite.position.copy(base);
      this.group.add(sprite);
      this.floaters.push({ sprite, mat, born, base, offset: item.slot });
    }
  }

  /** Red pulse + block icon when the robber denies production on a rolled hex */
  spawnRobberBlock(x: number, z: number): void {
    const born = performance.now();
    const ringGeo = new THREE.RingGeometry(0.55, 0.68, 6);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xc1121f,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.rotation.z = Math.PI / 6;
    ring.position.set(x, TILE_TOP + 0.06, z);
    ring.renderOrder = 45;
    this.group.add(ring);

    const spriteMat = new THREE.SpriteMaterial({
      map: iconTexture('🚫'),
      transparent: true,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(0.75, 0.75, 1);
    sprite.position.set(x, TILE_TOP + 0.95, z);
    sprite.renderOrder = 52;
    this.group.add(sprite);

    this.blockFx.push({ ring, ringMat, ringGeo, sprite, spriteMat, born, baseY: TILE_TOP + 0.95 });
  }

  updateFloaters(now: number): void {
    const LIFE = 1600;
    this.floaters = this.floaters.filter((f) => {
      const t = (now - f.born) / LIFE;
      if (t >= 1) {
        this.group.remove(f.sprite);
        f.mat.dispose();
        return false;
      }
      const ease = 1 - Math.pow(1 - Math.min(t * 1.4, 1), 3);
      f.sprite.position.y = f.base.y + ease * 1.6;
      f.mat.opacity = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      return true;
    });

    const BLOCK_LIFE = 1300;
    this.blockFx = this.blockFx.filter((fx) => {
      const t = (now - fx.born) / BLOCK_LIFE;
      if (t >= 1) {
        this.group.remove(fx.ring, fx.sprite);
        fx.ringMat.dispose();
        fx.ringGeo.dispose();
        fx.spriteMat.dispose();
        return false;
      }
      const pulse = 1 + Math.sin(t * Math.PI * 4) * 0.08 * (1 - t);
      fx.ring.scale.setScalar(0.85 + t * 0.45);
      fx.ringMat.opacity = t < 0.55 ? 0.85 : 0.85 * (1 - (t - 0.55) / 0.45);
      fx.sprite.position.y = fx.baseY + Math.sin(t * Math.PI) * 0.35;
      fx.sprite.scale.setScalar(0.75 * pulse);
      fx.spriteMat.opacity = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
      return true;
    });
  }

  clearFloaters(): void {
    for (const f of this.floaters) {
      this.group.remove(f.sprite);
      f.mat.dispose();
    }
    this.floaters = [];
    for (const fx of this.blockFx) {
      this.group.remove(fx.ring, fx.sprite);
      fx.ringMat.dispose();
      fx.ringGeo.dispose();
      fx.spriteMat.dispose();
    }
    this.blockFx = [];
  }

  // ---------- game objects & markers ----------


  private track<T extends { dispose(): void }>(d: T): T {
    this.disposables.push(d);
    return d;
  }

  private vertexPos(id: string): THREE.Vector3 {
    const [x, y] = id.split('_').map(Number);
    return new THREE.Vector3(x, TILE_TOP, y);
  }

  /** Rebuilds all roads, buildings and the robber from game state */
  syncGameObjects(
    roadOwners: Record<string, number>,
    vertexBuildings: Record<string, { player: number; city: boolean }>,
    playerColors: string[],
    robberHex: string
  ): void {
    this.dyn.clear();
    for (const [edgeId, owner] of Object.entries(roadOwners)) {
      const [a, b] = edgeId.split('|');
      const pa = this.vertexPos(a);
      const pb = this.vertexPos(b);
      const dir = new THREE.Vector3(pb.x - pa.x, 0, pb.z - pa.z);
      const len = dir.length();
      const y = TILE_TOP + 0.04;
      const geo = this.track(new THREE.CylinderGeometry(0.044, 0.044, Math.max(0.08, len * 0.86), 8));
      const mat = this.track(new THREE.MeshStandardMaterial({
        color: playerColors[owner],
        roughness: 0.42,
        metalness: 0.18,
      }));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(pa.clone().add(pb).multiplyScalar(0.5)).setY(y);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      mesh.castShadow = true;
      this.dyn.add(mesh);
    }
    for (const [vertex, building] of Object.entries(vertexBuildings)) {
      const pos = this.vertexPos(vertex);
      const color = playerColors[building.player];
      if (building.city) this.addCity(pos, color);
      else this.addSettlement(pos, color);
    }
    this.addRobber(robberHex);
  }

  private addSettlement(pos: THREE.Vector3, colorHex: string): void {
    const color = new THREE.Color(colorHex);
    const wall = this.track(new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 }));
    const roofMat = this.track(new THREE.MeshStandardMaterial({
      color: color.clone().multiplyScalar(0.72),
      roughness: 0.7,
    }));
    const trim = this.track(new THREE.MeshStandardMaterial({ color: 0xf2ebe0, roughness: 0.45 }));

    const foundation = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.3, 0.04, 0.26)),
      this.track(new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 0.9 })),
    );
    foundation.position.copy(pos).setY(pos.y + 0.03);
    foundation.rotation.y = Math.PI / 5;
    foundation.castShadow = true;

    const base = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.26, 0.2, 0.22)), wall);
    base.position.copy(pos).setY(pos.y + 0.12);
    base.rotation.y = Math.PI / 5;
    base.castShadow = true;

    const roof = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.2, 0.16, 4)), roofMat);
    roof.position.copy(pos).setY(pos.y + 0.3);
    roof.rotation.y = Math.PI / 5;
    roof.castShadow = true;

    const door = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.05, 0.08, 0.02)), trim);
    door.position.copy(pos).setY(pos.y + 0.08);
    door.rotation.y = Math.PI / 5;
    door.translateZ(0.115);

    const chimney = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.04, 0.1, 0.04)), trim);
    chimney.position.copy(pos).setY(pos.y + 0.34);
    chimney.rotation.y = Math.PI / 5;
    chimney.translateX(0.07);

    const window = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.05, 0.045, 0.02)),
      this.track(new THREE.MeshStandardMaterial({
        color: 0xf0e0a0,
        emissive: 0xc9a227,
        emissiveIntensity: 0.35,
        roughness: 0.3,
      })),
    );
    window.position.copy(pos).setY(pos.y + 0.16);
    window.rotation.y = Math.PI / 5;
    window.translateZ(0.115);

    this.dyn.add(foundation, base, roof, door, chimney, window);
  }

  private addCity(pos: THREE.Vector3, colorHex: string): void {
    const color = new THREE.Color(colorHex);
    const wall = this.track(new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.08 }));
    const roofMat = this.track(new THREE.MeshStandardMaterial({
      color: color.clone().multiplyScalar(0.68),
      roughness: 0.65,
    }));
    const stone = this.track(new THREE.MeshStandardMaterial({ color: 0xe8e0d4, roughness: 0.55 }));

    const hall = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.34, 0.26, 0.26)), wall);
    hall.position.copy(pos).setY(pos.y + 0.15);
    hall.rotation.y = Math.PI / 5;
    hall.castShadow = true;

    const roof = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.24, 0.18, 4)), roofMat);
    roof.position.copy(pos).setY(pos.y + 0.38);
    roof.rotation.y = Math.PI / 5;
    roof.castShadow = true;

    const tower = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.07, 0.08, 0.42, 8)), wall);
    tower.position.copy(pos).setY(pos.y + 0.25);
    tower.rotation.y = Math.PI / 5;
    tower.translateX(-0.16);
    tower.castShadow = true;

    const battlement = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 8)), stone);
    battlement.position.copy(tower.position).setY(pos.y + 0.48);

    const spire = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.08, 0.14, 6)), roofMat);
    spire.position.copy(tower.position).setY(pos.y + 0.58);
    spire.castShadow = true;

    const wing = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.16, 0.18, 0.16)), wall);
    wing.position.copy(pos).setY(pos.y + 0.12);
    wing.rotation.y = Math.PI / 5;
    wing.translateX(0.18);
    wing.castShadow = true;

    const wingRoof = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.13, 0.12, 4)), roofMat);
    wingRoof.position.copy(wing.position).setY(pos.y + 0.28);
    wingRoof.rotation.y = Math.PI / 5;

    this.dyn.add(hall, roof, tower, battlement, spire, wing, wingRoof);
  }

  private addRobber(robberHex: string): void {
    const [qx, qy] = robberHex.split(',').map(Number);
    const p = { x: Math.sqrt(3) * (qx + qy / 2), y: 1.5 * qy };
    const cloak = this.track(new THREE.MeshStandardMaterial({ color: 0x1a1a1e, roughness: 0.75 }));
    const trim = this.track(new THREE.MeshStandardMaterial({ color: 0x3a3a42, roughness: 0.55 }));

    const belt = this.track(new THREE.MeshStandardMaterial({
      color: 0xc9a227,
      roughness: 0.35,
      metalness: 0.55,
    }));
    const eye = this.track(new THREE.MeshStandardMaterial({
      color: 0xffcc66,
      emissive: 0xffaa33,
      emissiveIntensity: 0.8,
    }));

    const body = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.13, 0.4, 12)), cloak);
    body.position.set(p.x, TILE_TOP + 0.23, p.y + 0.28);
    body.castShadow = true;

    const head = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.08, 12, 10)), cloak);
    head.position.set(p.x, TILE_TOP + 0.48, p.y + 0.28);
    head.castShadow = true;

    const hood = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.1, 0.11, 10)), trim);
    hood.position.set(p.x, TILE_TOP + 0.57, p.y + 0.28);

    const sash = new THREE.Mesh(this.track(new THREE.TorusGeometry(0.09, 0.018, 6, 12)), belt);
    sash.position.set(p.x, TILE_TOP + 0.28, p.y + 0.28);
    sash.rotation.x = Math.PI / 2;

    const eyeL = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.018, 8, 6)), eye);
    eyeL.position.set(p.x - 0.03, TILE_TOP + 0.49, p.y + 0.34);
    const eyeR = eyeL.clone();
    eyeR.position.x = p.x + 0.03;

    this.dyn.add(body, head, hood, sash, eyeL, eyeR);
  }

  showVertexMarkers(ids: string[]): void {
    this.clearMarkers();
    for (const id of ids) {
      const geo = this.track(new THREE.SphereGeometry(0.11, 14, 12));
      const mat = this.track(new THREE.MeshStandardMaterial({
        color: MARKER_GREEN, transparent: true, opacity: 0.92,
        emissive: MARKER_GREEN, emissiveIntensity: 0.55,
      }));
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(this.vertexPos(id)).setY(TILE_TOP + 0.14);
      m.userData.targetId = id;
      m.userData.pulse = true;
      // Larger invisible hit target for touch
      const hitGeo = this.track(new THREE.SphereGeometry(0.42, 10, 8));
      const hitMat = this.track(new THREE.MeshStandardMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.position.copy(m.position);
      hit.userData.targetId = id;
      this.markers.add(m, hit);
    }
  }

  showEdgeMarkers(ids: string[]): void {
    this.clearMarkers();
    for (const id of ids) {
      const [a, b] = id.split('|');
      const pa = this.vertexPos(a);
      const pb = this.vertexPos(b);
      const len = pa.distanceTo(pb);
      const y = TILE_TOP + 0.12;
      const geo = this.track(new THREE.BoxGeometry(0.1, 0.06, len * 0.78));
      const mat = this.track(new THREE.MeshStandardMaterial({
        color: MARKER_GREEN, transparent: true, opacity: 0.9,
        emissive: MARKER_GREEN, emissiveIntensity: 0.45,
      }));
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(pa.clone().add(pb).multiplyScalar(0.5)).setY(y);
      m.lookAt(pb.x, y, pb.z);
      m.userData.targetId = id;
      m.userData.pulse = true;
      const hitGeo = this.track(new THREE.BoxGeometry(0.32, 0.22, len * 0.95));
      const hitMat = this.track(new THREE.MeshStandardMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.position.copy(m.position);
      hit.lookAt(pb.x, y, pb.z);
      hit.userData.targetId = id;
      this.markers.add(m, hit);
    }
  }

  showHexMarkers(hexKeys: string[], board: Board): void {
    this.clearMarkers();
    for (const hk of hexKeys) {
      const h = board.hexes[hk];
      if (!h) continue;
      const { x, y } = hexToPixel(h.coord);
      const geo = this.track(new THREE.RingGeometry(0.72, 0.82, 6));
      const mat = this.track(
        new THREE.MeshBasicMaterial({ color: 0xdd4444, transparent: true, opacity: 0.82, side: THREE.DoubleSide })
      );
      const ring = new THREE.Mesh(geo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, TILE_TOP + 0.02, y);
      ring.userData.pulse = true;
      this.markers.add(ring);
      const hitGeo = this.track(new THREE.CircleGeometry(1.05, 6));
      hitGeo.rotateX(-Math.PI / 2);
      hitGeo.rotateY(Math.PI / 6);
      const hitMat = this.track(
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
      );
      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.position.set(x, TILE_TOP + 0.03, y);
      hit.userData.targetId = hk;
      this.markers.add(hit);
    }
  }

  clearMarkers(): void {
    this.markers.clear();
  }

  get markerMeshes(): THREE.Object3D[] {
    return [...this.markers.children];
  }

  clear(): void {
    this.clearFloaters();
    this.group.clear();
    this.group.add(this.dyn);
    this.group.add(this.markers);
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.hexEntries = [];
    this.diceFx = null;
  }
}
