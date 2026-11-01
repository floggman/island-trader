import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Board, Hex } from '../core';
import { BoardView } from './boardView';
import { FOG_COLOR, SKY_COLOR } from './textures';

export class App {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  view: BoardView;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private hovered: THREE.Object3D | null = null;
  spawned = false;
  private lastNow = performance.now();
  private spawnStartMs = 0;
  private interactive: { objects: THREE.Object3D[]; cb: (obj: THREE.Object3D) => void } | null = null;
  private flyingTo = new THREE.Vector3();
  private flyFrom = new THREE.Vector3();
  private flyT = -1;

  private pointerDown = { x: 0, y: 0 };
  private pendingHit: THREE.Object3D | null = null;
  private glLost = false;
  private recovering = 0;

  onHexClick?: (hex: Hex) => void;
  onRecover: (() => void) | null = null;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      failIfMajorPerformanceCaveat: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.glLost = true;
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => this.recoverScene());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.recoverScene();
    });
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) this.recoverScene();
    });

    this.scene.background = new THREE.Color(SKY_COLOR);
    this.scene.fog = new THREE.Fog(FOG_COLOR, 34, 78);

    this.camera = new THREE.PerspectiveCamera(42, container.clientWidth / container.clientHeight, 0.1, 200);
    this.camera.position.set(0, 26, 20);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.1;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = false; // pan on the board plane
    this.controls.enableZoom = true;
    this.controls.zoomToCursor = true;
    this.controls.minDistance = 7;
    this.controls.maxDistance = 42;
    this.controls.minPolarAngle = 0.35; // not fully top-down
    this.controls.maxPolarAngle = Math.PI / 2.25; // don't go under the table
    this.controls.rotateSpeed = 0.55;
    this.controls.panSpeed = 1.05;
    this.controls.zoomSpeed = 1.15;
    // Map-like: drag moves the board, rotate is secondary
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    this.controls.touches = {
      ONE: THREE.TOUCH.PAN,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };
    this.controls.target.set(0, 0, 0);

    const hemi = new THREE.HemisphereLight(0xd8eefe, 0x4a6a3a, 0.72);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.15);
    sun.position.set(12, 20, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -16;
    sun.shadow.camera.right = 16;
    sun.shadow.camera.top = 16;
    sun.shadow.camera.bottom = -16;
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xa8c8e8, 0.35);
    fill.position.set(-10, 8, -6);
    this.scene.add(fill);
    this.scene.add(new THREE.AmbientLight(0xfff6ea, 0.32));

    this.view = new BoardView(this.scene);
    this.view.buildWater(this.scene);
    this.view.buildSkyDecor(this.scene);

    const el = this.renderer.domElement;
    el.style.touchAction = 'none';
    el.addEventListener('pointermove', (e) => this.updatePointer(e));
    el.addEventListener('pointerdown', (e) => {
      this.updatePointer(e);
      this.pointerDown = { x: e.clientX, y: e.clientY };
      this.pendingHit = this.pick();
    });
    el.addEventListener('pointerup', (e) => {
      const dx = e.clientX - this.pointerDown.x;
      const dy = e.clientY - this.pointerDown.y;
      if (dx * dx + dy * dy > 1024) return;
      this.updatePointer(e);
      const hit = this.pick() ?? this.pendingHit;
      this.pendingHit = null;
      if (!hit) return;
      if (this.interactive) this.interactive.cb(hit);
      else this.onHexClick?.((hit as THREE.Mesh).userData.hex as Hex);
    });

    const resize = () => this.onResize();
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => this.onResize()).observe(container);
    }
    this.renderer.setAnimationLoop(() => this.tick());
  }

  /** Route clicks to custom marker objects (placement mode) */
  setInteractive(objects: THREE.Object3D[], cb: (obj: THREE.Object3D) => void): void {
    this.interactive = { objects, cb };
  }

  clearInteractive(): void {
    this.interactive = null;
  }

  setBoardInteraction(enabled: boolean): void {
    this.controls.enabled = enabled;
    this.renderer.domElement.style.pointerEvents = enabled ? 'auto' : 'none';
  }

  /** Projects a world-space point to container-relative pixel coordinates */
  worldToScreen(v: THREE.Vector3): { x: number; y: number } {
    const p = v.clone().project(this.camera);
    return {
      x: (p.x * 0.5 + 0.5) * this.container.clientWidth,
      y: (-p.y * 0.5 + 0.5) * this.container.clientHeight,
    };
  }

  loadBoard(board: Board): void {
    this.view.build(board);
    this.spawned = false;
    this.spawnStartMs = performance.now();
    this.flyFrom.copy(this.camera.position);
    this.flyingTo.set(0, 15.2, 15.6);
    this.flyT = 0;
  }

  private updatePointer(e: PointerEvent): void {
    const rect = this.container.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private pick(): THREE.Object3D | null {
    if (!this.spawned) return null;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const targets = this.interactive ? this.interactive.objects : this.view.hexes;
    const hits = this.raycaster.intersectObjects(targets, true);
    let obj = hits[0]?.object ?? null;
    if (!this.interactive && obj && !obj.userData.hex) {
      let cur: THREE.Object3D | null = obj.parent;
      while (cur && !cur.userData.hex) cur = cur.parent;
      if (cur?.userData.hex) obj = cur;
    }
    return obj;
  }

  private tick(): void {
    const now = performance.now();
    const dt = (now - this.lastNow) / 1000;
    this.lastNow = now;
    const t = now / 1000;

    if (!this.spawned) this.spawned = !this.view.updateSpawn(now - this.spawnStartMs);
    this.view.animateWater(t);
    this.view.updateDecor(t);
    this.view.updateFloaters(now);
    this.view.updateDice(now);

    if (this.flyT >= 0) {
      this.controls.enabled = false;
      this.flyT += dt / 1.4;
      const p = Math.min(this.flyT, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      this.camera.position.lerpVectors(this.flyFrom, this.flyingTo, eased);
      this.controls.target.set(0, 0, 0);
      if (p >= 1) {
        this.flyT = -1;
        this.controls.enabled = true;
      }
    } else {
      // Keep the view over the island
      const maxPan = 11;
      const tgt = this.controls.target;
      tgt.x = THREE.MathUtils.clamp(tgt.x, -maxPan, maxPan);
      tgt.z = THREE.MathUtils.clamp(tgt.z, -maxPan, maxPan);
      tgt.y = 0;
    }

    const hit = this.pick();
    if (hit !== this.hovered) this.hovered = hit;
    if (!this.interactive) this.view.hover(hit as THREE.Mesh | null);
    this.renderer.domElement.style.cursor = hit ? 'pointer' : 'default';

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  private onResize(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 2 || h < 2) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  recoverScene(): void {
    if (this.recovering && !this.glLost) return;
    this.recovering = 1;
    this.glLost = false;
    window.setTimeout(() => { this.recovering = 0; }, 1200);
    try {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      this.onResize();
    } catch {
      /* context may still be invalid */
    }
    this.view.diceFx = null;
    this.onRecover?.();
  }
}
