import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SoundEngine } from './audio';
import {
  buildCockpitRig,
  buildEnemyModel,
  buildPickupModel,
  createSharedMaterials,
  type CockpitRig,
  type EnemyModel,
  type SharedMaterials,
} from './models';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import {
  EnemyKind,
  FlightMode,
  GamePhase,
  loadProgress,
  PickupKind,
  saveProgress,
  type GameSettings,
  type HudSnapshot,
  type RadarBlip,
  type StoredProgress,
  type TargetIndicator,
  type TrainingStep,
} from './types';
import { buildCavernWorld, type BoxCollider, type BuiltWorld } from './world';

// Pre-allocated math helpers (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);
const _qPitch = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _invQuat = new THREE.Quaternion();
const _proj = new THREE.Vector3();
const _tmpColor = new THREE.Color();
const _heatColor = new THREE.Color(0xf97316);
const _lookMat = new THREE.Matrix4();
const _prevPos = new THREE.Vector3();
const _segAB = new THREE.Vector3();
const _segAC = new THREE.Vector3();
const _aimTarget = new THREE.Vector3();
const _boxNorm = new THREE.Vector3();

// Zero-GC swept point-to-segment squared distance (eliminates high-speed laser tunneling)
function segmentSphereDistSq(
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
): number {
  _segAB.subVectors(b, a);
  _segAC.subVectors(c, a);
  const abLenSq = _segAB.lengthSq();
  if (abLenSq < 1e-8) return _segAC.lengthSq();
  const t = THREE.MathUtils.clamp(_segAC.dot(_segAB) / abLenSq, 0, 1);
  _segAB.multiplyScalar(t).add(a);
  return _segAB.distanceToSquared(c);
}

// Zero-GC slab test for segment vs axis-aligned bounding box (maze walls)
function segmentIntersectsBox(
  a: THREE.Vector3,
  b: THREE.Vector3,
  box: BoxCollider,
): boolean {
  let tMin = 0;
  let tMax = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;

  if (Math.abs(dx) < 1e-8) {
    if (a.x < box.min.x || a.x > box.max.x) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (box.min.x - a.x) * inv;
    let t2 = (box.max.x - a.x) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dy) < 1e-8) {
    if (a.y < box.min.y || a.y > box.max.y) return false;
  } else {
    const inv = 1 / dy;
    let t1 = (box.min.y - a.y) * inv;
    let t2 = (box.max.y - a.y) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-8) {
    if (a.z < box.min.z || a.z > box.max.z) return false;
  } else {
    const inv = 1 / dz;
    let t1 = (box.min.z - a.z) * inv;
    let t2 = (box.max.z - a.z) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return true;
}

// Push sphere cleanly outside an axis-aligned box; writes push normal into outNormal
function pushSphereOutOfBox(
  pos: THREE.Vector3,
  radius: number,
  box: BoxCollider,
  outNormal: THREE.Vector3,
): boolean {
  const cx = THREE.MathUtils.clamp(pos.x, box.min.x, box.max.x);
  const cy = THREE.MathUtils.clamp(pos.y, box.min.y, box.max.y);
  const cz = THREE.MathUtils.clamp(pos.z, box.min.z, box.max.z);
  const dx = pos.x - cx;
  const dy = pos.y - cy;
  const dz = pos.z - cz;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq >= radius * radius) return false;

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    outNormal.set(dx / dist, dy / dist, dz / dist);
    pos.set(cx + outNormal.x * radius, cy + outNormal.y * radius, cz + outNormal.z * radius);
    return true;
  }

  // Fallback if center is strictly inside the box: eject along shallowest face
  const dl = pos.x - box.min.x;
  const dr = box.max.x - pos.x;
  const db = pos.y - box.min.y;
  const dt = box.max.y - pos.y;
  const dn = pos.z - box.min.z;
  const df = box.max.z - pos.z;
  const m = Math.min(dl, dr, db, dt, dn, df);
  if (m === dl) {
    pos.x = box.min.x - radius;
    outNormal.set(-1, 0, 0);
  } else if (m === dr) {
    pos.x = box.max.x + radius;
    outNormal.set(1, 0, 0);
  } else if (m === dn) {
    pos.z = box.min.z - radius;
    outNormal.set(0, 0, -1);
  } else if (m === df) {
    pos.z = box.max.z + radius;
    outNormal.set(0, 0, 1);
  } else if (m === db) {
    pos.y = box.min.y - radius;
    outNormal.set(0, -1, 0);
  } else {
    pos.y = box.max.y + radius;
    outNormal.set(0, 1, 0);
  }
  return true;
}

interface SectorEntity {
  id: string;
  name: string;
  position: THREE.Vector3;
  hp: number;
  maxHp: number;
  alive: boolean;
  hitFlash: number;
  radius: number;
}

interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  model: EnemyModel;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  hp: number;
  maxHp: number;
  radius: number;
  fireCooldown: number;
  hitFlash: number;
  strafeSign: number;
  strafeTimer: number;
  homePos: THREE.Vector3;
}

interface ProjectileEntity {
  mesh: THREE.Object3D;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  fromPlayer: boolean;
  isMissile: boolean;
  targetEnemy: EnemyEntity | null;
  targetCore: SectorEntity | null;
  damage: number;
  life: number;
  maxLife: number;
  smokeTimer: number;
}

interface PickupEntity {
  mesh: THREE.Group;
  position: THREE.Vector3;
  kind: PickupKind;
  bobOffset: number;
  alive: boolean;
}

interface ParticleEntity {
  mesh: THREE.Mesh | THREE.Sprite;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
  scaleStart: number;
  scaleEnd: number;
  spin?: THREE.Vector3;
}

interface FlashLightEntity {
  light: THREE.PointLight;
  life: number;
  maxLife: number;
  maxIntensity: number;
}

export class HeliosEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private settings: GameSettings;
  private progress: StoredProgress;
  private isSoftwareGl: boolean;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;

  private tex: ProceduralTextureSet;
  private mats: SharedMaterials;
  private cockpit: CockpitRig;
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private headlight: THREE.SpotLight;
  private headlightTarget: THREE.Object3D;
  private sound = new SoundEngine();

  private world: BuiltWorld | null = null;
  private sectors: SectorEntity[] = [];
  private enemies: EnemyEntity[] = [];
  private projectiles: ProjectileEntity[] = [];
  private pickups: PickupEntity[] = [];
  private particles: ParticleEntity[] = [];
  private flashes: FlashLightEntity[] = [];

  // Shared disposable FX geometries
  private boltGeoPlayer: THREE.CylinderGeometry;
  private boltGeoEnemy: THREE.SphereGeometry;
  private missileGeo: THREE.CylinderGeometry;
  private sparkMatCyan: THREE.SpriteMaterial;
  private sparkMatAmber: THREE.SpriteMaterial;
  private sparkMatRed: THREE.SpriteMaterial;
  private smokeMat: THREE.SpriteMaterial;
  private debrisGeo: THREE.DodecahedronGeometry;
  private debrisMat: THREE.MeshStandardMaterial;
  private ringWaveGeo: THREE.TorusGeometry;
  private boltMatPlayer: THREE.MeshBasicMaterial;
  private boltMatEnemy: THREE.MeshBasicMaterial;
  private boltMatDriller: THREE.MeshBasicMaterial;
  private missileMat: THREE.MeshStandardMaterial;

  // Game state
  private phase: GamePhase = GamePhase.Title;
  private sectorNumber = 1;
  private sectorName = 'Extraction Basin';
  private score = 0;
  private dronesDestroyed = 0;
  private elapsedTime = 0;
  private titleTime = 0;
  private gateOpen = false;
  private gateOpenProgress = 0;

  // Player 6DoF ship state
  private shipPos = new THREE.Vector3(0, 4, 58);
  private shipQuat = new THREE.Quaternion();
  private shipVel = new THREE.Vector3();
  private pitchVel = 0;
  private yawVel = 0;
  private rollVel = 0;
  private shield = 100;
  private maxShield = 100;
  private energy = 100;
  private maxEnergy = 100;
  private missiles = 8;
  private maxMissiles = 16;
  private boostCharge = 1.0;
  private boosting = false;
  private headlightOn = true;
  private autoLevelActive = false;

  // Weapon & feedback timers
  private laserCooldown = 0;
  private missileCooldown = 0;
  private nextBarrelLeft = true;
  private leftRecoil = 0;
  private rightRecoil = 0;
  private leftFlash = 0;
  private rightFlash = 0;
  private weaponHeat = 0;
  private shakeMag = 0;
  private damageFlash = 0;
  private pickupFlash: 'none' | 'shield' | 'energy' | 'missile' = 'none';
  private pickupFlashAlpha = 0;
  private hitMarker = 0;
  private noticeText = '';
  private noticeAlpha = 0;
  private nextEnemyId = 1;
  private lockOnActive = false;
  private lastRollInputTime = 0;
  private timeSinceDamage = 10;
  private mouseLookAccum = 0;
  private trainingSteps: TrainingStep[] = [];
  private trainingComplete = false;
  private autoLevelingNow = false;
  private lastHitEnemy: EnemyEntity | null = null;
  private lastHitCore: SectorEntity | null = null;
  private lastHitTimer = 0;

  // Input state
  private keys = new Set<string>();
  private pointerLocked = false;
  private mouseDownLeft = false;
  private mouseDownDrag = false;
  private dragLastX = 0;
  private dragLastY = 0;
  private pendingMouseX = 0;
  private pendingMouseY = 0;

  // Loop management
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private hudEmitAccum = 0;
  private simTime = 0;

  // Bound handlers
  private handleResizeBound: () => void;
  private handleKeyDownBound: (e: KeyboardEvent) => void;
  private handleKeyUpBound: (e: KeyboardEvent) => void;
  private handleMouseMoveBound: (e: MouseEvent) => void;
  private handleMouseDownBound: (e: MouseEvent) => void;
  private handleMouseUpBound: (e: MouseEvent) => void;
  private handleContextMenuBound: (e: MouseEvent) => void;
  private handlePointerLockChangeBound: () => void;
  private handleContextLostBound: (e: Event) => void;
  private handleContextRestoredBound: () => void;

  constructor(
    container: HTMLElement,
    initialSettings: GameSettings,
    onHudUpdate: (snapshot: HudSnapshot) => void,
  ) {
    this.container = container;
    this.settings = { ...initialSettings };
    this.onHudUpdate = onHudUpdate;
    this.progress = loadProgress();
    this.sound.setMuted(this.settings.muted);

    // Software WebGL detection from GPU renderer string (never UA)
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2') || probe.getContext('webgl');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = false; // dynamic cavern lighting + bloom reads cleaner and faster

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090f18);
    this.scene.fog = new THREE.FogExp2(0x0b1320, 0.0042);

    this.camera = new THREE.PerspectiveCamera(
      this.settings.fov,
      width / height,
      0.15,
      620,
    );
    this.scene.add(this.camera);

    // Studio environment reflections (PMREM + RoomEnvironment) on every device
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Balanced warm/cool cavern lighting rig (updated per sector theme)
    this.hemiLight = new THREE.HemisphereLight(0x6394c8, 0x2f2119, 0.92);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffdfb0, 1.45);
    this.keyLight.position.set(45, 130, 35);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x4f84bd, 0.65);
    this.rimLight.position.set(-80, -35, -90);
    this.scene.add(this.rimLight);

    // Dynamic ship headlight spotlight attached to camera
    this.headlight = new THREE.SpotLight(0xfff1dc, 120, 165, Math.PI / 4.2, 0.52, 1.25);
    this.headlight.position.set(0, -0.35, 0.2);
    this.headlightTarget = new THREE.Object3D();
    this.headlightTarget.position.set(0, -0.2, -30);
    this.camera.add(this.headlight);
    this.camera.add(this.headlightTarget);
    this.headlight.target = this.headlightTarget;

    // Procedural textures & shared PBR materials
    this.tex = createProceduralTextures(this.renderer);
    this.mats = createSharedMaterials(this.tex);

    // First-person cockpit rig attached to camera
    this.cockpit = buildCockpitRig(this.mats);
    this.camera.add(this.cockpit.group);

    // Shared FX assets (sleek precision twin laser bolts)
    this.boltGeoPlayer = new THREE.CylinderGeometry(0.03, 0.03, 1.85, 6);
    this.boltGeoPlayer.rotateX(Math.PI / 2);
    this.boltGeoEnemy = new THREE.SphereGeometry(0.55, 8, 8);
    this.missileGeo = new THREE.CylinderGeometry(0.24, 0.28, 2.2, 8);
    this.missileGeo.rotateX(Math.PI / 2);

    this.boltMatPlayer = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
    });
    this.boltMatEnemy = new THREE.MeshBasicMaterial({
      color: 0xfb7185,
    });
    this.boltMatDriller = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
    });
    this.missileMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.6,
      roughness: 0.3,
      metalness: 0.6,
    });

    this.sparkMatCyan = new THREE.SpriteMaterial({
      map: this.tex.sparkSprite,
      color: 0x67e8f9,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMatAmber = new THREE.SpriteMaterial({
      map: this.tex.sparkSprite,
      color: 0xf59e0b,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMatRed = new THREE.SpriteMaterial({
      map: this.tex.sparkSprite,
      color: 0xf87171,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.smokeMat = new THREE.SpriteMaterial({
      map: this.tex.smokeSprite,
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });

    this.debrisGeo = new THREE.DodecahedronGeometry(0.65, 0);
    this.debrisMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.75,
      roughness: 0.4,
    });
    this.ringWaveGeo = new THREE.TorusGeometry(1, 0.09, 8, 28);

    // Post-processing bloom only on hardware GPUs
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.52,
        0.48,
        0.82,
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    }

    // Build initial sector cavern
    this.loadSector(1);

    // Pre-compile shaders once on GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind DOM event listeners
    this.handleResizeBound = this.onResize.bind(this);
    this.handleKeyDownBound = this.onKeyDown.bind(this);
    this.handleKeyUpBound = this.onKeyUp.bind(this);
    this.handleMouseMoveBound = this.onMouseMove.bind(this);
    this.handleMouseDownBound = this.onMouseDown.bind(this);
    this.handleMouseUpBound = this.onMouseUp.bind(this);
    this.handleContextMenuBound = (e: MouseEvent) => e.preventDefault();
    this.handlePointerLockChangeBound = this.onPointerLockChange.bind(this);
    this.handleContextLostBound = (e: Event) => {
      e.preventDefault();
      this.cancelScheduledFrame();
    };
    this.handleContextRestoredBound = () => {
      this.scheduleNextFrame();
    };

    window.addEventListener('resize', this.handleResizeBound);
    window.addEventListener('keydown', this.handleKeyDownBound);
    window.addEventListener('keyup', this.handleKeyUpBound);
    window.addEventListener('mousemove', this.handleMouseMoveBound);
    this.renderer.domElement.addEventListener('mousedown', this.handleMouseDownBound);
    window.addEventListener('mouseup', this.handleMouseUpBound);
    this.renderer.domElement.addEventListener('contextmenu', this.handleContextMenuBound);
    document.addEventListener('pointerlockchange', this.handlePointerLockChangeBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.emitHud();
    this.clock.start();
    this.scheduleNextFrame();
  }

  private clearEntities(): void {
    for (const e of this.enemies) {
      this.scene.remove(e.model.group);
      e.model.bodyMat.dispose();
      e.model.eyeMat.dispose();
    }
    this.enemies = [];

    for (const p of this.projectiles) {
      this.scene.remove(p.mesh);
    }
    this.projectiles = [];

    for (const pk of this.pickups) {
      this.scene.remove(pk.mesh);
    }
    this.pickups = [];

    for (const pt of this.particles) {
      this.scene.remove(pt.mesh);
      if (pt.mesh instanceof THREE.Mesh) {
        const m = pt.mesh.material;
        if (m instanceof THREE.Material && m !== this.debrisMat) m.dispose();
      } else if (
        pt.mesh.material !== this.sparkMatCyan &&
        pt.mesh.material !== this.sparkMatAmber &&
        pt.mesh.material !== this.sparkMatRed &&
        pt.mesh.material !== this.smokeMat
      ) {
        pt.mesh.material.dispose();
      }
    }
    this.particles = [];

    for (const fl of this.flashes) {
      this.scene.remove(fl.light);
    }
    this.flashes = [];

    if (this.world) {
      this.scene.remove(this.world.group);
      this.world.dispose();
      this.world = null;
    }
    this.sectors = [];
  }

  private loadSector(sectorNum: number, freshRun = false): void {
    this.clearEntities();
    this.sectorNumber = sectorNum;
    this.gateOpen = false;
    this.gateOpenProgress = 0;

    this.world = buildCavernWorld(this.tex, this.mats, sectorNum);
    this.sectorName = this.world.sectorName;
    this.scene.add(this.world.group);

    // Apply per-sector atmosphere, fog, and lighting palette
    const theme = this.world.theme;
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.setHex(theme.background);
    } else {
      this.scene.background = new THREE.Color(theme.background);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(theme.fogColor);
      this.scene.fog.density = theme.fogDensity;
    } else {
      this.scene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);
    }
    this.hemiLight.color.setHex(theme.hemiSky);
    this.hemiLight.groundColor.setHex(theme.hemiGround);
    this.hemiLight.intensity = theme.hemiIntensity;
    this.keyLight.color.setHex(theme.keyColor);
    this.keyLight.intensity = theme.keyIntensity;
    this.rimLight.color.setHex(theme.rimColor);
    this.rimLight.intensity = theme.rimIntensity;

    // Populate sector reactor core targets
    const coreHp = 180 + (sectorNum - 1) * 45;
    this.sectors = this.world.sectors.map((s) => ({
      id: s.id,
      name: s.name,
      position: s.position.clone(),
      hp: coreHp,
      maxHp: coreHp,
      alive: true,
      hitFlash: 0,
      radius: 6.2,
    }));

    // Spawn autonomous drone patrols
    for (let i = 0; i < this.world.droneSpawns.length; i++) {
      const pos = this.world.droneSpawns[i];
      const kind = i % 3 === 0 ? EnemyKind.Driller : EnemyKind.Stinger;
      this.spawnEnemy(kind, pos);
    }

    // Spawn anchored security turrets
    for (const ts of this.world.turretSpawns) {
      this.spawnEnemy(EnemyKind.Turret, ts.pos);
    }

    // Spawn pickups
    for (const ps of this.world.pickupSpawns) {
      const kind =
        ps.kind === 'shield'
          ? PickupKind.Shield
          : ps.kind === 'energy'
            ? PickupKind.Energy
            : PickupKind.Missile;
      this.spawnPickup(kind, ps.pos);
    }

    // Reset player ship at sector-specific spawn position and heading
    this.shipPos.copy(this.world.playerSpawnPos);
    this.shipQuat.setFromAxisAngle(_axisY, this.world.playerSpawnYaw);
    this.shipVel.set(0, 0, 0);
    this.pitchVel = 0;
    this.yawVel = 0;
    this.rollVel = 0;
    this.boostCharge = 1.0;
    this.boosting = false;
    this.weaponHeat = 0;
    this.damageFlash = 0;
    this.hitMarker = 0;
    this.pickupFlashAlpha = 0;

    if (!freshRun && sectorNum > 1) {
      this.shield = Math.min(this.maxShield, this.shield + 40);
      this.energy = this.maxEnergy;
      this.missiles = Math.min(this.maxMissiles, this.missiles + 5);
    } else {
      this.shield = this.maxShield;
      this.energy = this.maxEnergy;
      this.missiles = 8;
    }

    this.showNotice(
      this.isNovice()
        ? `Sector ${sectorNum}: ${this.sectorName} — Novice Mode`
        : `Sector ${sectorNum}: ${this.sectorName} — Destroy 4 reactor cores`,
    );
  }

  private isNovice(): boolean {
    return this.settings.flightMode === FlightMode.Novice;
  }

  private createInitialTrainingSteps(): TrainingStep[] {
    return [
      { id: 'thrust', label: 'Thrust forward or back', keys: 'W / S', done: false },
      { id: 'strafe', label: 'Strafe left or right', keys: 'A / D', done: false },
      { id: 'vertical', label: 'Slide up or down', keys: 'Space / C', done: false },
      { id: 'roll', label: 'Roll your ship', keys: 'Q / E', done: false },
      { id: 'look', label: 'Pitch and yaw to aim', keys: 'Mouse', done: false },
      { id: 'boost', label: 'Use afterburner boost', keys: 'Shift', done: false },
      { id: 'laser', label: 'Fire twin lasers', keys: 'LMB / F', done: false },
      { id: 'missile', label: 'Launch a homing missile', keys: 'RMB / G', done: false },
    ];
  }

  private completeTrainingStep(id: string): void {
    if (!this.isNovice() || this.trainingComplete) return;
    const step = this.trainingSteps.find((s) => s.id === id);
    if (!step || step.done) return;
    step.done = true;
    this.sound.playStepComplete();
    if (this.trainingSteps.every((s) => s.done)) {
      this.trainingComplete = true;
      this.sound.playGateOpen();
      this.showNotice('Controls mastered — Destroy the 4 reactors or switch to Standard');
    }
  }

  resetTraining(): void {
    this.trainingSteps = this.createInitialTrainingSteps();
    this.trainingComplete = false;
    this.mouseLookAccum = 0;
    this.emitHud();
  }

  private spawnEnemy(kind: EnemyKind, pos: THREE.Vector3): EnemyEntity {
    const model = buildEnemyModel(kind, this.mats);
    model.group.position.copy(pos);
    this.scene.add(model.group);

    const sectorBonus = (this.sectorNumber - 1) * 14;
    const hpMult = this.isNovice() ? 0.72 : 1.0;
    const hp = Math.round(
      (kind === EnemyKind.Driller
        ? 95 + sectorBonus
        : kind === EnemyKind.Turret
          ? 70 + sectorBonus
          : 48 + sectorBonus * 0.7) * hpMult,
    );

    const entity: EnemyEntity = {
      id: this.nextEnemyId++,
      kind,
      model,
      position: pos.clone(),
      velocity: new THREE.Vector3(),
      hp,
      maxHp: hp,
      radius: kind === EnemyKind.Driller ? 3.9 : kind === EnemyKind.Turret ? 2.6 : 2.9,
      fireCooldown: 1.0 + Math.random() * 1.8,
      hitFlash: 0,
      strafeSign: Math.random() > 0.5 ? 1 : -1,
      strafeTimer: 1.5 + Math.random() * 2.5,
      homePos: pos.clone(),
    };
    this.enemies.push(entity);
    return entity;
  }

  private spawnPickup(kind: PickupKind, pos: THREE.Vector3): void {
    const mesh = buildPickupModel(kind, this.mats);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.pickups.push({
      mesh,
      position: pos.clone(),
      kind,
      bobOffset: Math.random() * Math.PI * 2,
      alive: true,
    });
  }

  private showNotice(text: string): void {
    this.noticeText = text;
    this.noticeAlpha = 2.6;
  }

  // Public controls for React UI
  startGame(mode?: FlightMode, startSector = 1): void {
    this.sound.unlock();
    if (mode && mode !== this.settings.flightMode) {
      this.settings = { ...this.settings, flightMode: mode };
    }
    this.score = 0;
    this.dronesDestroyed = 0;
    this.elapsedTime = 0;
    this.timeSinceDamage = 10;
    this.trainingSteps = this.createInitialTrainingSteps();
    this.trainingComplete = false;
    this.mouseLookAccum = 0;
    this.loadSector(Math.max(1, startSector), true);
    this.phase = GamePhase.Playing;
    this.requestLock();
    this.emitHud();
  }

  setFlightMode(mode: FlightMode): void {
    if (this.settings.flightMode === mode) return;
    this.settings = { ...this.settings, flightMode: mode };
    if (mode === FlightMode.Novice) {
      if (this.trainingSteps.length === 0) {
        this.trainingSteps = this.createInitialTrainingSteps();
        this.trainingComplete = false;
        this.mouseLookAccum = 0;
      }
      this.showNotice('Novice Mode enabled — Bots hold fire for safe aiming practice');
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        if (!this.projectiles[i].fromPlayer) {
          this.removeProjectile(i);
        }
      }
    } else {
      this.autoLevelActive = false;
      this.autoLevelingNow = false;
      this.showNotice('Standard Mode enabled — Full unassisted 6DoF flight');
    }
    this.emitHud();
  }

  nextSector(): void {
    this.sound.unlock();
    this.loadSector(this.sectorNumber + 1);
    this.phase = GamePhase.Playing;
    this.requestLock();
    this.emitHud();
  }

  resumeGame(): void {
    if (this.phase !== GamePhase.Paused) return;
    this.sound.unlock();
    this.phase = GamePhase.Playing;
    this.requestLock();
    this.emitHud();
  }

  pauseGame(): void {
    if (this.phase !== GamePhase.Playing) return;
    this.phase = GamePhase.Paused;
    this.keys.clear();
    this.mouseDownLeft = false;
    this.mouseDownDrag = false;
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.emitHud();
  }

  restartSector(): void {
    this.sound.unlock();
    this.score = 0;
    this.dronesDestroyed = 0;
    this.elapsedTime = 0;
    this.loadSector(this.sectorNumber, true);
    this.phase = GamePhase.Playing;
    this.requestLock();
    this.emitHud();
  }

  triggerAutoLevel(): void {
    this.autoLevelActive = true;
  }

  toggleHeadlight(): void {
    this.headlightOn = !this.headlightOn;
    this.emitHud();
  }

  updateSettings(next: GameSettings): void {
    this.settings = { ...next };
    this.sound.setMuted(next.muted);
    this.camera.fov = next.fov;
    this.camera.updateProjectionMatrix();
    this.emitHud();
  }

  requestLock(): void {
    try {
      const p = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // Graceful fallback: click-and-drag steering remains active
        });
      }
    } catch {
      // ignore in sandboxed iframes
    }
  }

  // Event handlers
  private onResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(width, height);
    }
  }

  private onPointerLockChange(): void {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHud();
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) {
      if (this.phase === GamePhase.Playing) e.preventDefault();
    }

    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.phase === GamePhase.Playing) {
        this.pauseGame();
      } else if (this.phase === GamePhase.Paused) {
        this.resumeGame();
      }
      return;
    }

    if (e.code === 'KeyH' && this.phase === GamePhase.Playing) {
      this.toggleHeadlight();
      return;
    }

    if ((e.code === 'KeyX' || e.code === 'Tab') && this.phase === GamePhase.Playing) {
      this.autoLevelActive = true;
      return;
    }

    if (e.code === 'KeyG' && this.phase === GamePhase.Playing) {
      this.fireMissile();
      return;
    }

    this.keys.add(e.code);
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private onMouseDown(e: MouseEvent): void {
    if (this.phase !== GamePhase.Playing) return;
    this.sound.unlock();
    if (!this.pointerLocked) {
      this.requestLock();
      this.mouseDownDrag = true;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
    }
    if (e.button === 0) {
      this.mouseDownLeft = true;
    } else if (e.button === 2) {
      this.fireMissile();
    }
  }

  private onMouseUp(e: MouseEvent): void {
    if (e.button === 0) {
      this.mouseDownLeft = false;
    }
    this.mouseDownDrag = false;
  }

  private onMouseMove(e: MouseEvent): void {
    if (this.phase !== GamePhase.Playing) return;
    if (this.pointerLocked) {
      this.pendingMouseX += Math.max(-140, Math.min(140, e.movementX));
      this.pendingMouseY += Math.max(-140, Math.min(140, e.movementY));
    } else if (this.mouseDownDrag) {
      this.pendingMouseX += (e.clientX - this.dragLastX) * 1.3;
      this.pendingMouseY += (e.clientY - this.dragLastY) * 1.3;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
    }
  }

  // Loop scheduling with software-WebGL afterDraw pacing
  private cancelScheduledFrame(): void {
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    if (this.disposed) return;
    const rawDt = this.clock.getDelta();
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.simTime += dt;

    this.animateWorld(dt);

    if (this.phase === GamePhase.Title) {
      this.updateTitleCamera(dt);
    } else if (this.phase === GamePhase.Playing) {
      this.elapsedTime += dt;
      this.updatePlayer(dt);
      this.updateWeapons(dt);
      this.updateEnemies(dt);
      this.updateProjectiles(dt);
      this.updatePickups(dt);
      this.checkGateVictory();
    } else {
      // Gently decay audio hum while paused/finished
      this.sound.updateEngine(0, false, false);
    }

    this.updateParticles(dt);
    this.updateFlashes(dt);
    this.updateCockpitFX(dt);

    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // Throttle React HUD snapshots to ~20 Hz for silky UI & zero frame stutter
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.scheduleNextFrame();
  }

  private updateTitleCamera(dt: number): void {
    this.titleTime += dt;
    const angle = this.titleTime * 0.14;
    const rad = 76;
    const camX = Math.sin(angle) * rad;
    const camZ = Math.cos(angle) * rad;
    const camY = 12 + Math.sin(angle * 1.4) * 14;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(0, 2, -25);
    this.cockpit.group.visible = false;
    this.headlight.intensity = 55;
    this.sound.updateEngine(0, false, false);
  }

  private animateWorld(dt: number): void {
    if (!this.world) return;

    // Spin reactor cores & containment gyro rings
    for (let i = 0; i < this.world.sectors.length; i++) {
      const s = this.sectors[i];
      const r = this.world.sectors[i].reactor;
      if (!s.alive) {
        r.coreMesh.visible = false;
        r.ringA.visible = false;
        r.ringB.visible = false;
        r.beaconLight.intensity = Math.max(0, r.beaconLight.intensity - dt * 120);
        r.beaconMat.emissiveIntensity = 0.05;
        continue;
      }
      r.coreMesh.rotation.y += dt * 0.9;
      r.coreMesh.rotation.x += dt * 0.45;
      r.ringA.rotation.x += dt * 1.15;
      r.ringA.rotation.y += dt * 0.55;
      r.ringB.rotation.z -= dt * 1.4;
      r.ringB.rotation.x += dt * 0.35;

      // Subtle pulse + damage hit flash
      const pulse = 2.3 + Math.sin(this.simTime * 3.4 + i) * 0.45;
      if (s.hitFlash > 0) {
        s.hitFlash = Math.max(0, s.hitFlash - dt * 6);
        r.coreMat.emissive.setHex(0xffffff);
        r.coreMat.emissiveIntensity = 4.2;
      } else {
        r.coreMat.emissive.setHex(0xff6b00);
        r.coreMat.emissiveIntensity = pulse;
      }
    }

    // Animate central extraction gate
    const gate = this.world.gate;
    this.gateOpenProgress = THREE.MathUtils.damp(
      this.gateOpenProgress,
      this.gateOpen ? 1 : 0,
      3.5,
      dt,
    );
    gate.outerRing.rotation.z += dt * (this.gateOpen ? 0.45 : 0.1);
    gate.innerRing.rotation.z -= dt * (this.gateOpen ? 1.35 : 0.32);
    gate.fieldMat.uniforms.uTime.value = this.simTime;
    gate.fieldMat.uniforms.uOpen.value = this.gateOpenProgress;

    if (this.gateOpen) {
      gate.accentMat.emissive.setHex(0x10b981);
      gate.accentMat.color.setHex(0x6ee7b7);
      gate.gateLight.color.setHex(0x14f0c0);
      gate.gateLight.intensity = 145 + Math.sin(this.simTime * 5) * 35;
    } else {
      gate.accentMat.emissive.setHex(0xff8800);
      gate.accentMat.color.setHex(0xffb347);
      gate.gateLight.color.setHex(0xf59e0b);
      gate.gateLight.intensity = 75;
    }

    // Subtle rotation on guide rings
    for (let i = 0; i < this.world.guideRings.length; i++) {
      this.world.guideRings[i].rotation.z += dt * (i % 2 === 0 ? 0.18 : -0.18);
    }

    // Optional terrain-specific animations (magma scroll, rotating crane rings)
    this.world.update?.(this.simTime, dt);

    // Gentle vertical drift on ambient dust motes
    const dAttr = this.world.dustPoints.geometry.attributes.position as THREE.BufferAttribute;
    const base = this.world.dustBasePos;
    const count = dAttr.count;
    for (let i = 0; i < count; i += 3) {
      dAttr.setY(i, base[i * 3 + 1] + Math.sin(this.simTime * 0.45 + i) * 1.8);
    }
    dAttr.needsUpdate = true;
  }

  private updatePlayer(dt: number): void {
    this.cockpit.group.visible = true;

    // Derive local ship basis vectors from current quaternion
    _right.set(1, 0, 0).applyQuaternion(this.shipQuat);
    _up.set(0, 1, 0).applyQuaternion(this.shipQuat);
    _forward.set(0, 0, -1).applyQuaternion(this.shipQuat);

    // Rotational input (mouse pitch/yaw + keyboard roll Q/E + optional J/L/I/K)
    const novice = this.isNovice();
    const sens = (novice ? 0.0019 : 0.0024) * this.settings.mouseSensitivity;
    const ySign = this.settings.invertY ? 1 : -1;
    const rawLookMag = Math.abs(this.pendingMouseX) + Math.abs(this.pendingMouseY);
    if (novice && rawLookMag > 0) {
      this.mouseLookAccum += rawLookMag;
      if (this.mouseLookAccum > 140) this.completeTrainingStep('look');
    }
    let targetPitchDelta = this.pendingMouseY * sens * ySign;
    let targetYawDelta = -this.pendingMouseX * sens;
    this.pendingMouseX = 0;
    this.pendingMouseY = 0;

    if (this.keys.has('KeyI')) targetPitchDelta += (novice ? 1.7 : 2.2) * dt;
    if (this.keys.has('KeyK')) targetPitchDelta -= (novice ? 1.7 : 2.2) * dt;
    if (this.keys.has('KeyJ')) targetYawDelta += (novice ? 1.8 : 2.3) * dt;
    if (this.keys.has('KeyL')) targetYawDelta -= (novice ? 1.8 : 2.3) * dt;
    if (
      novice &&
      (this.keys.has('KeyI') || this.keys.has('KeyK') || this.keys.has('KeyJ') || this.keys.has('KeyL'))
    ) {
      this.completeTrainingStep('look');
    }

    let rollInput = 0;
    if (this.keys.has('KeyQ')) rollInput += 1;
    if (this.keys.has('KeyE')) rollInput -= 1;

    if (rollInput !== 0) {
      this.autoLevelActive = false;
      this.lastRollInputTime = this.simTime;
      if (novice) this.completeTrainingStep('roll');
    } else if (Math.abs(targetPitchDelta) > 0.001) {
      this.autoLevelActive = false;
    }

    // Smooth angular velocity damping (crisp mouse response + weighty Descent roll)
    this.pitchVel = THREE.MathUtils.damp(this.pitchVel, targetPitchDelta / dt, 18, dt);
    this.yawVel = THREE.MathUtils.damp(this.yawVel, targetYawDelta / dt, 18, dt);
    const maxRollSpeed = novice ? 1.85 : 2.45;
    this.rollVel = THREE.MathUtils.damp(this.rollVel, rollInput * maxRollSpeed, 8.5, dt);

    // Horizon auto-level: manual tap (X/Tab) in all modes, plus soft automatic recovery in Novice mode
    const noviceAutoLevel =
      novice && rollInput === 0 && this.simTime - this.lastRollInputTime > 0.45;
    this.autoLevelingNow = false;
    if (this.autoLevelActive || noviceAutoLevel) {
      const rightWorldY = _right.y;
      if (Math.abs(rightWorldY) > 0.02) {
        const gain = this.autoLevelActive ? 3.8 : 2.1;
        const maxT = this.autoLevelActive ? 2.0 : 1.15;
        const levelTorque = THREE.MathUtils.clamp(-rightWorldY * gain, -maxT, maxT);
        this.rollVel = THREE.MathUtils.damp(this.rollVel, levelTorque, this.autoLevelActive ? 10 : 6.5, dt);
        this.autoLevelingNow = true;
      } else if (this.autoLevelActive && Math.abs(this.rollVel) < 0.05) {
        this.autoLevelActive = false;
      }
    }

    // Apply local-space quaternion rotations (true 6DoF, zero gimbal lock!)
    _qYaw.setFromAxisAngle(_axisY, this.yawVel * dt);
    _qPitch.setFromAxisAngle(_axisX, this.pitchVel * dt);
    _qRoll.setFromAxisAngle(_axisZ, this.rollVel * dt);
    this.shipQuat.multiply(_qYaw).multiply(_qPitch).multiply(_qRoll).normalize();

    // Refresh basis after rotation
    _right.set(1, 0, 0).applyQuaternion(this.shipQuat);
    _up.set(0, 1, 0).applyQuaternion(this.shipQuat);
    _forward.set(0, 0, -1).applyQuaternion(this.shipQuat);

    // Translation thrust along all 3 local axes
    const thrustForward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const thrustRight =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const thrustUp =
      (this.keys.has('Space') ? 1 : 0) -
      (this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.keys.has('ControlRight') ? 1 : 0);

    if (novice) {
      if (thrustForward !== 0) this.completeTrainingStep('thrust');
      if (thrustRight !== 0) this.completeTrainingStep('strafe');
      if (thrustUp !== 0) this.completeTrainingStep('vertical');
    }

    // Afterburner boost
    const wantsBoost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const moving = thrustForward !== 0 || thrustRight !== 0 || thrustUp !== 0;
    if (wantsBoost && moving && this.boostCharge > 0.04) {
      this.boosting = true;
      this.boostCharge = Math.max(0, this.boostCharge - dt * (novice ? 0.3 : 0.42));
      if (novice) this.completeTrainingStep('boost');
    } else {
      this.boosting = false;
      this.boostCharge = Math.min(1, this.boostCharge + dt * (novice ? 0.34 : 0.24));
    }

    const baseAccel = this.boosting ? (novice ? 98 : 132) : novice ? 62 : 76;
    _v1.set(0, 0, 0);
    _v1.addScaledVector(_forward, thrustForward);
    _v1.addScaledVector(_right, thrustRight);
    _v1.addScaledVector(_up, thrustUp);
    if (_v1.lengthSq() > 1) _v1.normalize();
    this.shipVel.addScaledVector(_v1, baseAccel * dt);

    // Inertial zero-G damping (crisper stop in Novice mode for easy learning)
    const drag = this.boosting ? (novice ? 2.6 : 1.85) : novice ? 3.5 : 2.35;
    const dampFactor = Math.exp(-drag * dt);
    this.shipVel.multiplyScalar(dampFactor);

    const maxSpeed = this.boosting ? (novice ? 50 : 68) : novice ? 30 : 42;
    const speed = this.shipVel.length();
    if (speed > maxSpeed) {
      this.shipVel.multiplyScalar(maxSpeed / speed);
    }

    this.shipPos.addScaledVector(this.shipVel, dt);
    this.resolveShipCollisions(dt);

    // Update camera transform + subtle screen shake
    this.camera.position.copy(this.shipPos);
    this.camera.quaternion.copy(this.shipQuat);
    if (this.shakeMag > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeMag;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeMag;
      this.camera.position.z += (Math.random() - 0.5) * this.shakeMag;
      this.shakeMag = Math.max(0, this.shakeMag - dt * 2.8);
    }

    // Dynamic FOV kick on Afterburner boost
    const targetFov = this.settings.fov + (this.boosting ? 11 : Math.min(5, speed * 0.1));
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
      this.camera.updateProjectionMatrix();
    }

    // Headlight toggle
    const targetHeadlight = this.headlightOn ? 145 : 0;
    this.headlight.intensity = THREE.MathUtils.damp(
      this.headlight.intensity,
      targetHeadlight,
      10,
      dt,
    );

    // Energy regeneration + slow passive shield recharge when out of combat in Novice mode
    this.timeSinceDamage += dt;
    this.energy = Math.min(this.maxEnergy, this.energy + dt * (novice ? 13.5 : 9.5));
    if (novice && this.timeSinceDamage > 3.0 && this.shield < this.maxShield) {
      this.shield = Math.min(this.maxShield, this.shield + dt * 9.0);
    }
    this.weaponHeat = Math.max(0, this.weaponHeat - dt * 0.72);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.6);
    this.hitMarker = Math.max(0, this.hitMarker - dt * 3.0);
    this.lastHitTimer = Math.max(0, this.lastHitTimer - dt);
    if (this.lastHitTimer <= 0) {
      this.lastHitEnemy = null;
      this.lastHitCore = null;
    }
    this.pickupFlashAlpha = Math.max(0, this.pickupFlashAlpha - dt * 2.2);
    this.noticeAlpha = Math.max(0, this.noticeAlpha - dt * 0.75);

    this.sound.updateEngine(speed / 42, this.boosting, true);
  }

  private resolveShipCollisions(dt: number): void {
    if (!this.world) return;
    const shipRadius = 2.6;

    // 1. Custom sector boundary containment (dome, silo cylinder, twin lobes union, maze box)
    if (this.world.constrainPoint(this.shipPos, shipRadius, _v2)) {
      const vn = this.shipVel.dot(_v2);
      if (vn < 0) {
        if (-vn > 16) {
          this.sound.playHullImpact(Math.min(1, -vn / 40));
          this.shakeMag = Math.max(this.shakeMag, 0.25);
        }
        this.shipVel.addScaledVector(_v2, -vn * 1.35);
      }
    }

    // 2. Sphere colliders (pillars & floating rock monoliths)
    for (const c of this.world.colliders) {
      _v2.subVectors(this.shipPos, c.center);
      const minDist = c.radius + shipRadius;
      const distSq = _v2.lengthSq();
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        _v2.multiplyScalar(1 / dist);
        this.shipPos.copy(c.center).addScaledVector(_v2, minDist);
        const vn = this.shipVel.dot(_v2);
        if (vn < 0) {
          if (-vn > 12) {
            this.sound.playHullImpact(Math.min(1, -vn / 35));
            this.shakeMag = Math.max(this.shakeMag, 0.28);
            this.spawnSparks(this.shipPos.clone().addScaledVector(_v2, -shipRadius), 6, 'amber');
          }
          this.shipVel.addScaledVector(_v2, -vn * 1.45);
        }
      }
    }

    // 2b. AABB box colliders (Drift Maze corridor walls)
    for (const box of this.world.boxColliders) {
      if (pushSphereOutOfBox(this.shipPos, shipRadius, box, _boxNorm)) {
        const vn = this.shipVel.dot(_boxNorm);
        if (vn < 0) {
          if (-vn > 12) {
            this.sound.playHullImpact(Math.min(1, -vn / 35));
            this.shakeMag = Math.max(this.shakeMag, 0.24);
            this.spawnSparks(this.shipPos.clone().addScaledVector(_boxNorm, -shipRadius), 5, 'amber');
          }
          this.shipVel.addScaledVector(_boxNorm, -vn * 1.4);
        }
      }
    }

    // 3. Reactor Pylon collision spheres (prevent flying inside live cores)
    for (const s of this.sectors) {
      if (!s.alive) continue;
      _v2.subVectors(this.shipPos, s.position);
      const minDist = s.radius + shipRadius + 1.8;
      const distSq = _v2.lengthSq();
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        _v2.multiplyScalar(1 / dist);
        this.shipPos.copy(s.position).addScaledVector(_v2, minDist);
        const vn = this.shipVel.dot(_v2);
        if (vn < 0) {
          this.shipVel.addScaledVector(_v2, -vn * 1.5);
          this.sound.playHullImpact(0.6);
          if (!this.isNovice()) {
            this.damagePlayer(dt * 12 + 2.5);
          }
        }
      }
    }
  }

  private findLockTarget(): { enemy: EnemyEntity | null; core: SectorEntity | null } {
    _forward.set(0, 0, -1).applyQuaternion(this.shipQuat);
    let bestScore = 0.88; // cos(~28 deg lock cone)
    let bestEnemy: EnemyEntity | null = null;
    let bestCore: SectorEntity | null = null;

    for (const e of this.enemies) {
      _v1.subVectors(e.position, this.shipPos);
      const d = _v1.length();
      if (d > 175 || d < 1) continue;
      _v1.multiplyScalar(1 / d);
      const dot = _v1.dot(_forward);
      if (dot > bestScore) {
        bestScore = dot;
        bestEnemy = e;
        bestCore = null;
      }
    }

    for (const s of this.sectors) {
      if (!s.alive) continue;
      _v1.subVectors(s.position, this.shipPos);
      const d = _v1.length();
      if (d > 195 || d < 1) continue;
      _v1.multiplyScalar(1 / d);
      const dot = _v1.dot(_forward);
      if (dot > bestScore) {
        bestScore = dot;
        bestCore = s;
        bestEnemy = null;
      }
    }

    return { enemy: bestEnemy, core: bestCore };
  }

  private updateWeapons(dt: number): void {
    this.laserCooldown = Math.max(0, this.laserCooldown - dt);
    this.missileCooldown = Math.max(0, this.missileCooldown - dt);

    const lock = this.findLockTarget();
    this.lockOnActive = this.missiles > 0 && Boolean(lock.enemy || lock.core);

    const wantsFire = this.mouseDownLeft || this.keys.has('KeyF');
    if (wantsFire && this.laserCooldown <= 0 && this.energy >= 2.6) {
      this.fireLaser();
    }
  }

  private fireLaser(): void {
    this.energy = Math.max(0, this.energy - 2.6);
    this.laserCooldown = 0.115;
    this.weaponHeat = Math.min(1, this.weaponHeat + 0.11);

    const isLeft = this.nextBarrelLeft;
    this.nextBarrelLeft = !this.nextBarrelLeft;
    const side = isLeft ? -1 : 1;

    // Find lock target BEFORE computing aim vector (findLockTarget mutates _v1!)
    const lock = this.isNovice() ? this.findLockTarget() : null;

    _right.set(1, 0, 0).applyQuaternion(this.shipQuat);
    _up.set(0, 1, 0).applyQuaternion(this.shipQuat);
    _forward.set(0, 0, -1).applyQuaternion(this.shipQuat);

    const spawnPos = this.shipPos
      .clone()
      .addScaledVector(_right, side * 0.72)
      .addScaledVector(_up, -0.32)
      .addScaledVector(_forward, 2.4);

    // Converge laser cleanly onto crosshair point 85m ahead (with gentle aim assist in Novice mode)
    _aimTarget.copy(this.shipPos).addScaledVector(_forward, 85);
    if (this.isNovice() && lock) {
      const targetObj = lock.enemy?.position ?? lock.core?.position ?? null;
      if (targetObj) {
        _v2.subVectors(targetObj, this.shipPos).normalize();
        if (_v2.dot(_forward) > 0.94) {
          _aimTarget.copy(targetObj);
        }
      }
      this.completeTrainingStep('laser');
    } else if (this.isNovice()) {
      this.completeTrainingStep('laser');
    }
    const dir = _aimTarget.sub(spawnPos).normalize();

    const mesh = new THREE.Mesh(this.boltGeoPlayer, this.boltMatPlayer);
    mesh.position.copy(spawnPos);
    mesh.quaternion.setFromUnitVectors(_v2.set(0, 0, 1), dir);
    this.scene.add(mesh);

    // Keep bolt aligned to crosshair while strafing (only inherit slight forward speed)
    const forwardSpeed = Math.max(0, this.shipVel.dot(_forward));
    this.projectiles.push({
      mesh,
      position: spawnPos,
      velocity: dir.multiplyScalar(175 + forwardSpeed * 0.35),
      fromPlayer: true,
      isMissile: false,
      targetEnemy: null,
      targetCore: null,
      damage: 24,
      life: 1.8,
      maxLife: 1.8,
      smokeTimer: 0,
    });

    if (isLeft) {
      this.leftRecoil = 0.24;
      this.leftFlash = 0.08;
    } else {
      this.rightRecoil = 0.24;
      this.rightFlash = 0.08;
    }
    this.cockpit.muzzleLight.intensity = 16;
    this.sound.playLaser();
  }

  private fireMissile(): void {
    if (this.missileCooldown > 0 || this.missiles <= 0) return;
    this.missiles--;
    this.missileCooldown = 0.55;

    const lock = this.findLockTarget();
    _right.set(1, 0, 0).applyQuaternion(this.shipQuat);
    _up.set(0, 1, 0).applyQuaternion(this.shipQuat);
    _forward.set(0, 0, -1).applyQuaternion(this.shipQuat);

    const spawnPos = this.shipPos
      .clone()
      .addScaledVector(_up, -0.75)
      .addScaledVector(_forward, 2.0);

    const mesh = new THREE.Mesh(this.missileGeo, this.missileMat);
    mesh.position.copy(spawnPos);
    mesh.quaternion.copy(this.shipQuat);
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      position: spawnPos,
      velocity: _forward.clone().multiplyScalar(86).addScaledVector(this.shipVel, 0.3),
      fromPlayer: true,
      isMissile: true,
      targetEnemy: lock.enemy,
      targetCore: lock.core,
      damage: 68,
      life: 3.8,
      maxLife: 3.8,
      smokeTimer: 0,
    });

    this.shakeMag = Math.max(this.shakeMag, 0.14);
    this.cockpit.muzzleLight.intensity = 28;
    this.sound.playMissileLaunch();
    if (this.isNovice()) this.completeTrainingStep('missile');
  }

  private updateCockpitFX(dt: number): void {
    this.leftRecoil = THREE.MathUtils.damp(this.leftRecoil, 0, 18, dt);
    this.rightRecoil = THREE.MathUtils.damp(this.rightRecoil, 0, 18, dt);
    this.leftFlash = Math.max(0, this.leftFlash - dt);
    this.rightFlash = Math.max(0, this.rightFlash - dt);

    // Subtle inertial sway as the ship turns & strafes
    const swayX = THREE.MathUtils.clamp(-this.yawVel * 0.035, -0.08, 0.08);
    const swayY = THREE.MathUtils.clamp(this.pitchVel * 0.03, -0.06, 0.06);

    this.cockpit.leftBarrel.position.set(-0.76 + swayX, -0.44 + swayY, -0.82 + this.leftRecoil);
    this.cockpit.rightBarrel.position.set(0.76 + swayX, -0.44 + swayY, -0.82 + this.rightRecoil);

    (this.cockpit.leftMuzzle.material as THREE.MeshBasicMaterial).opacity =
      this.leftFlash > 0 ? 0.95 : 0;
    (this.cockpit.rightMuzzle.material as THREE.MeshBasicMaterial).opacity =
      this.rightFlash > 0 ? 0.95 : 0;
    this.cockpit.muzzleLight.intensity = THREE.MathUtils.damp(
      this.cockpit.muzzleLight.intensity,
      0,
      24,
      dt,
    );

    // Subtle heat glow shift from cyan toward warm amber under rapid fire
    _tmpColor.setHex(0x22d3ee).lerp(_heatColor, this.weaponHeat);
    this.cockpit.cannonGlowMat.emissive.copy(_tmpColor);
  }

  private updateEnemies(dt: number): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.model.rotor) {
        e.model.rotor.rotation.z += dt * 3.2;
      }

      if (e.hitFlash > 0) {
        e.hitFlash = Math.max(0, e.hitFlash - dt * 5.5);
        e.model.bodyMat.emissive.setHex(0xffffff);
        e.model.bodyMat.emissiveIntensity = e.hitFlash * 2.4;
      } else {
        e.model.bodyMat.emissive.setHex(0x000000);
        e.model.bodyMat.emissiveIntensity = 0;
      }

      _v1.subVectors(this.shipPos, e.position);
      const dist = _v1.length();
      if (dist > 0.001) _v1.multiplyScalar(1 / dist);

      // Smoothly orient enemy nose toward player when aware
      const aggroDist = e.kind === EnemyKind.Turret ? 115 : 138;
      if (dist < aggroDist) {
        _v2.copy(e.position).add(_v1);
        _lookMat.lookAt(_v2, e.position, _axisY);
        _qYaw.setFromRotationMatrix(_lookMat);
        e.model.group.quaternion.slerp(_qYaw, 1 - Math.exp(-3.6 * dt));

        // Autonomous 3D movement for non-turret drones
        if (e.kind !== EnemyKind.Turret) {
          e.strafeTimer -= dt;
          if (e.strafeTimer <= 0) {
            e.strafeSign *= -1;
            e.strafeTimer = 2.0 + Math.random() * 2.5;
          }

          const desiredDist = e.kind === EnemyKind.Driller ? 34 : 26;
          const speed = e.kind === EnemyKind.Driller ? 14 : 22;

          _right.crossVectors(_v1, _worldUp.set(0, 1, 0));
          if (_right.lengthSq() < 0.01) _right.set(1, 0, 0);
          _right.normalize();

          _v3.set(0, 0, 0);
          if (dist > desiredDist + 6) _v3.addScaledVector(_v1, 1);
          else if (dist < desiredDist - 8) _v3.addScaledVector(_v1, -0.75);
          _v3.addScaledVector(_right, e.strafeSign * 0.72);
          _v3.y += Math.sin(this.simTime * 1.4 + e.id) * 0.45;
          if (_v3.lengthSq() > 0.01) _v3.normalize();

          e.velocity.lerp(_v3.multiplyScalar(speed), 1 - Math.exp(-3.2 * dt));
          e.position.addScaledVector(e.velocity, dt);

          // Soft separation from other drones
          for (let j = 0; j < this.enemies.length; j++) {
            if (i === j) continue;
            const other = this.enemies[j];
            _v2.subVectors(e.position, other.position);
            const sepDist = _v2.length();
            if (sepDist > 0.01 && sepDist < 10) {
              e.position.addScaledVector(_v2.multiplyScalar(1 / sepDist), (10 - sepDist) * dt * 2.2);
            }
          }
          // Keep drones cleanly inside sector bounds & outside maze walls
          if (this.world) {
            this.world.constrainPoint(e.position, e.radius + 0.6, _boxNorm);
            for (const box of this.world.boxColliders) {
              pushSphereOutOfBox(e.position, e.radius + 0.6, box, _boxNorm);
            }
          }
          e.model.group.position.copy(e.position);
        }

        // Fire plasma bursts when facing roughly at player & clear line of sight (disabled in Novice mode)
        if (!this.isNovice()) {
          e.fireCooldown -= dt;
          if (e.fireCooldown <= 0 && dist < 110) {
            let blocked = false;
            if (this.world && this.world.boxColliders.length > 0) {
              for (const box of this.world.boxColliders) {
                if (segmentIntersectsBox(e.position, this.shipPos, box)) {
                  blocked = true;
                  break;
                }
              }
            }
            if (!blocked) {
              this.fireEnemyProjectile(e, _v1);
              e.fireCooldown =
                e.kind === EnemyKind.Stinger
                  ? 1.35 + Math.random() * 0.75
                  : e.kind === EnemyKind.Driller
                    ? 1.7 + Math.random() * 0.9
                    : 1.55 + Math.random() * 0.8;
            } else {
              e.fireCooldown = 0.45;
            }
          }
        }
      } else if (e.kind !== EnemyKind.Turret) {
        // Gentle idle patrol around home point
        e.position.x = e.homePos.x + Math.sin(this.simTime * 0.4 + e.id) * 8;
        e.position.y = e.homePos.y + Math.cos(this.simTime * 0.6 + e.id) * 4;
        e.model.group.position.copy(e.position);
        e.model.group.rotation.y += dt * 0.4;
      }
    }
  }

  private fireEnemyProjectile(e: EnemyEntity, dirToPlayer: THREE.Vector3): void {
    if (this.isNovice()) return;
    const mat = e.kind === EnemyKind.Driller ? this.boltMatDriller : this.boltMatEnemy;
    const mesh = new THREE.Mesh(this.boltGeoEnemy, mat);
    const spawnPos = e.position.clone().addScaledVector(dirToPlayer, e.radius + 0.8);
    mesh.position.copy(spawnPos);
    const scale = e.kind === EnemyKind.Driller ? 1.35 : 0.9;
    mesh.scale.setScalar(scale);
    this.scene.add(mesh);

    const speedBase = e.kind === EnemyKind.Stinger ? 62 : e.kind === EnemyKind.Driller ? 54 : 58;
    const speed = this.isNovice() ? speedBase * 0.68 : speedBase;
    const dmgBase = e.kind === EnemyKind.Driller ? 11 : 7;
    const dmg = this.isNovice() ? Math.max(2, Math.round(dmgBase * 0.55)) : dmgBase;

    this.projectiles.push({
      mesh,
      position: spawnPos,
      velocity: dirToPlayer.clone().multiplyScalar(speed),
      fromPlayer: false,
      isMissile: false,
      targetEnemy: null,
      targetCore: null,
      damage: dmg,
      life: 2.8,
      maxLife: 2.8,
      smokeTimer: 0,
    });

    if (e.position.distanceTo(this.shipPos) < 85) {
      this.sound.playEnemyShot();
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.removeProjectile(i);
        continue;
      }

      // Homing steering for player missiles
      if (p.isMissile) {
        let targetPos: THREE.Vector3 | null = null;
        if (p.targetEnemy && this.enemies.includes(p.targetEnemy)) {
          targetPos = p.targetEnemy.position;
        } else if (p.targetCore && p.targetCore.alive) {
          targetPos = p.targetCore.position;
        }
        if (targetPos) {
          _v1.subVectors(targetPos, p.position).normalize();
          const curSpeed = p.velocity.length();
          _v2.copy(p.velocity).normalize().lerp(_v1, 1 - Math.exp(-5.2 * dt)).normalize();
          p.velocity.copy(_v2).multiplyScalar(Math.max(86, curSpeed));
          p.mesh.quaternion.setFromUnitVectors(_v3.set(0, 0, 1), _v2);
        }
        p.smokeTimer -= dt;
        if (p.smokeTimer <= 0) {
          p.smokeTimer = 0.032;
          this.spawnSmoke(p.position);
        }
      }

      _prevPos.copy(p.position);
      p.position.addScaledVector(p.velocity, dt);
      p.mesh.position.copy(p.position);

      let hit = false;

      if (p.fromPlayer) {
        // Check enemy hits using swept segment-vs-sphere (zero tunneling!)
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          const hitRad = e.radius + (p.isMissile ? 2.6 : 1.85);
          if (segmentSphereDistSq(_prevPos, p.position, e.position) <= hitRad * hitRad) {
            e.hp -= p.damage;
            e.hitFlash = 1.0;
            this.hitMarker = 1.0;
            this.lastHitEnemy = e;
            this.lastHitCore = null;
            this.lastHitTimer = 2.2;
            this.sound.playHitConfirm();
            if (p.isMissile) {
              this.spawnExplosion(e.position, 0.9, 0xf59e0b);
            } else {
              this.spawnSparks(p.position, 9, 'cyan');
            }
            if (e.hp <= 0) {
              if (this.lastHitEnemy === e) {
                this.lastHitEnemy = null;
                this.lastHitTimer = 0;
              }
              this.destroyEnemy(j);
            }
            hit = true;
            break;
          }
        }

        // Check reactor core hits using swept segment-vs-sphere
        if (!hit) {
          for (const s of this.sectors) {
            if (!s.alive) continue;
            const hitRad = s.radius + (p.isMissile ? 3.2 : 2.6);
            if (segmentSphereDistSq(_prevPos, p.position, s.position) <= hitRad * hitRad) {
              s.hp -= p.damage;
              s.hitFlash = 1.0;
              this.hitMarker = 1.0;
              this.lastHitCore = s;
              this.lastHitEnemy = null;
              this.lastHitTimer = 2.2;
              this.sound.playHitConfirm();
              if (p.isMissile) {
                this.spawnExplosion(p.position, 1.0, 0xff8c1a);
              } else {
                this.spawnSparks(p.position, 9, 'amber');
              }
              if (s.hp <= 0) {
                if (this.lastHitCore === s) {
                  this.lastHitCore = null;
                  this.lastHitTimer = 0;
                }
                this.destroyReactorCore(s);
              }
              hit = true;
              break;
            }
          }
        }
      } else {
        // Enemy bolt vs player ship (swept segment check)
        if (segmentSphereDistSq(_prevPos, p.position, this.shipPos) <= 3.6 * 3.6) {
          this.damagePlayer(p.damage);
          this.spawnSparks(p.position, 8, 'red');
          hit = true;
        }
      }

      // Check obstacle collisions (swept segment check)
      if (!hit && this.world) {
        for (const c of this.world.colliders) {
          if (segmentSphereDistSq(_prevPos, p.position, c.center) <= c.radius * c.radius) {
            this.spawnSparks(p.position, 5, p.fromPlayer ? 'cyan' : 'amber');
            hit = true;
            break;
          }
        }
        if (!hit && this.world.boxColliders.length > 0) {
          for (const box of this.world.boxColliders) {
            if (segmentIntersectsBox(_prevPos, p.position, box)) {
              this.spawnSparks(p.position, 5, p.fromPlayer ? 'cyan' : 'amber');
              hit = true;
              break;
            }
          }
        }
        if (!hit && this.world.constrainPoint(p.position, 0.25, _boxNorm)) {
          this.spawnSparks(p.position, 5, p.fromPlayer ? 'cyan' : 'amber');
          hit = true;
        }
      }

      if (hit) {
        this.removeProjectile(i);
      }
    }
  }

  private removeProjectile(index: number): void {
    const p = this.projectiles[index];
    this.scene.remove(p.mesh);
    this.projectiles.splice(index, 1);
  }

  private destroyEnemy(index: number): void {
    const e = this.enemies[index];
    this.spawnExplosion(
      e.position,
      e.kind === EnemyKind.Driller ? 1.45 : 1.0,
      e.kind === EnemyKind.Driller ? 0xf59e0b : 0xef4444,
    );
    this.sound.playExplosion(e.kind === EnemyKind.Driller ? 1.2 : 0.85);

    this.scene.remove(e.model.group);
    e.model.bodyMat.dispose();
    e.model.eyeMat.dispose();
    this.enemies.splice(index, 1);

    this.dronesDestroyed++;
    this.score +=
      e.kind === EnemyKind.Driller ? 250 : e.kind === EnemyKind.Turret ? 180 : 150;

    // Chance to drop useful supply canister
    const roll = Math.random();
    if (roll < 0.34) {
      this.spawnPickup(PickupKind.Shield, e.position);
    } else if (roll < 0.62) {
      this.spawnPickup(PickupKind.Energy, e.position);
    } else if (roll < 0.85) {
      this.spawnPickup(PickupKind.Missile, e.position);
    }
  }

  private destroyReactorCore(s: SectorEntity): void {
    s.alive = false;
    s.hp = 0;
    this.score += 1000;
    this.shakeMag = Math.max(this.shakeMag, 0.75);
    this.spawnExplosion(s.position, 2.5, 0xff8c1a);
    this.sound.playExplosion(1.9);

    const remaining = this.sectors.filter((x) => x.alive).length;
    if (remaining === 0) {
      this.gateOpen = true;
      this.sound.playGateOpen();
      this.showNotice('All reactors destroyed — Extraction Gate open at center');
    } else {
      this.showNotice(`${s.name} destroyed — ${remaining} remaining`);
    }
  }

  private damagePlayer(amount: number): void {
    if (this.phase !== GamePhase.Playing) return;
    this.timeSinceDamage = 0;
    this.shield = Math.max(0, this.shield - amount);
    this.damageFlash = Math.min(1, this.damageFlash + 0.45);
    this.shakeMag = Math.max(this.shakeMag, 0.25);
    this.sound.playHullImpact(0.75);

    if (this.shield <= 0) {
      this.phase = GamePhase.GameOver;
      this.sound.playExplosion(1.6);
      this.saveHighScore(false);
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock();
      }
      this.emitHud();
    }
  }

  private updatePickups(dt: number): void {
    const magnetRange = this.isNovice() ? 30 : 22;
    const magnetRangeSq = magnetRange * magnetRange;
    const collectDistSq = 9.5 * 9.5;

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      if (!pk.alive) continue;
      pk.mesh.rotation.y += dt * 1.6;
      pk.mesh.rotation.x += dt * 0.6;

      // Gentle magnetic tractor pull when flying near a drop
      _v1.subVectors(this.shipPos, pk.position);
      const distSq = _v1.lengthSq();
      if (distSq < magnetRangeSq && distSq > 0.01) {
        const dist = Math.sqrt(distSq);
        const pullT = 1 - dist / magnetRange;
        const pullSpeed = 16 + pullT * 52;
        pk.position.addScaledVector(_v1, (pullSpeed * dt) / dist);
      }

      pk.mesh.position.set(
        pk.position.x,
        pk.position.y + Math.sin(this.simTime * 2.4 + pk.bobOffset) * 0.7,
        pk.position.z,
      );

      if (pk.mesh.position.distanceToSquared(this.shipPos) < collectDistSq) {
        let bonusOnly = false;
        if (pk.kind === PickupKind.Shield) {
          if (this.shield < this.maxShield) {
            const gain = Math.min(28, Math.round(this.maxShield - this.shield));
            this.shield = Math.min(this.maxShield, this.shield + 28);
            this.showNotice(`Shield +${gain}%`);
          } else {
            bonusOnly = true;
            this.showNotice('Shield full · +75 bonus');
          }
          this.pickupFlash = 'shield';
          this.sound.playPickup('shield');
        } else if (pk.kind === PickupKind.Energy) {
          if (this.energy < this.maxEnergy || this.boostCharge < 0.99) {
            this.energy = Math.min(this.maxEnergy, this.energy + 45);
            this.boostCharge = 1.0;
            this.showNotice('Energy recharged');
          } else {
            bonusOnly = true;
            this.showNotice('Energy full · +75 bonus');
          }
          this.pickupFlash = 'energy';
          this.sound.playPickup('energy');
        } else {
          if (this.missiles < this.maxMissiles) {
            const gain = Math.min(3, this.maxMissiles - this.missiles);
            this.missiles = Math.min(this.maxMissiles, this.missiles + 3);
            this.showNotice(`Missiles +${gain}`);
          } else {
            bonusOnly = true;
            this.showNotice('Missiles full · +75 bonus');
          }
          this.pickupFlash = 'missile';
          this.sound.playPickup('missile');
        }

        this.pickupFlashAlpha = 0.55;
        this.score += bonusOnly ? 75 : 50;
        pk.alive = false;
        this.scene.remove(pk.mesh);
        this.pickups.splice(i, 1);
      }
    }
  }

  private checkGateVictory(): void {
    if (!this.gateOpen) return;
    if (this.shipPos.length() < 16.8) {
      this.score += 1500;
      this.phase = GamePhase.Victory;
      this.sound.playGateOpen();
      this.saveHighScore(true);
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock();
      }
      this.emitHud();
    }
  }

  private saveHighScore(clearedSector: boolean): void {
    let changed = false;
    if (this.score > this.progress.bestScore) {
      this.progress.bestScore = this.score;
      changed = true;
    }
    if (clearedSector) {
      if (this.progress.bestTime === null || this.elapsedTime < this.progress.bestTime) {
        this.progress.bestTime = this.elapsedTime;
        changed = true;
      }
      if (this.sectorNumber + 1 > this.progress.highestSector) {
        this.progress.highestSector = this.sectorNumber + 1;
        changed = true;
      }
    }
    if (changed) saveProgress(this.progress);
  }

  // Particle FX spawners
  private spawnSparks(
    pos: THREE.Vector3,
    count: number,
    color: 'cyan' | 'amber' | 'red',
  ): void {
    const mat =
      color === 'cyan'
        ? this.sparkMatCyan
        : color === 'amber'
          ? this.sparkMatAmber
          : this.sparkMatRed;
    for (let i = 0; i < count; i++) {
      const sprite = new THREE.Sprite(mat);
      sprite.position.copy(pos);
      const speed = 10 + Math.random() * 24;
      const vel = new THREE.Vector3(
        Math.random() - 0.5,
        Math.random() - 0.5,
        Math.random() - 0.5,
      )
        .normalize()
        .multiplyScalar(speed);
      this.scene.add(sprite);
      this.particles.push({
        mesh: sprite,
        velocity: vel,
        life: 0.25 + Math.random() * 0.22,
        maxLife: 0.45,
        scaleStart: 1.5,
        scaleEnd: 0.1,
      });
    }
  }

  private spawnSmoke(pos: THREE.Vector3): void {
    const sprite = new THREE.Sprite(this.smokeMat);
    sprite.position.copy(pos);
    this.scene.add(sprite);
    this.particles.push({
      mesh: sprite,
      velocity: new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2,
      ),
      life: 0.42,
      maxLife: 0.42,
      scaleStart: 1.1,
      scaleEnd: 3.4,
    });
  }

  private spawnExplosion(pos: THREE.Vector3, scale: number, colorHex: number): void {
    // Dynamic explosion point light
    const light = new THREE.PointLight(colorHex, 160 * scale, 95 * scale, 1.4);
    light.position.copy(pos);
    this.scene.add(light);
    this.flashes.push({
      light,
      life: 0.48,
      maxLife: 0.48,
      maxIntensity: 160 * scale,
    });

    // Expanding shockwave ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.ringWaveGeo, ringMat);
    ring.position.copy(pos);
    ring.lookAt(this.camera.position);
    this.scene.add(ring);
    this.particles.push({
      mesh: ring,
      velocity: new THREE.Vector3(),
      life: 0.5,
      maxLife: 0.5,
      scaleStart: 1.5 * scale,
      scaleEnd: 14 * scale,
    });

    // Fireball glowing sprites
    const fireCount = Math.floor(12 * scale);
    for (let i = 0; i < fireCount; i++) {
      const sprite = new THREE.Sprite(
        i % 2 === 0 ? this.sparkMatAmber : this.sparkMatRed,
      );
      sprite.position.copy(pos);
      const vel = new THREE.Vector3(
        Math.random() - 0.5,
        Math.random() - 0.5,
        Math.random() - 0.5,
      )
        .normalize()
        .multiplyScalar((8 + Math.random() * 24) * scale);
      this.scene.add(sprite);
      this.particles.push({
        mesh: sprite,
        velocity: vel,
        life: 0.4 + Math.random() * 0.45,
        maxLife: 0.85,
        scaleStart: 4.2 * scale,
        scaleEnd: 0.5,
      });
    }

    // Tumbling metallic debris chunks
    const debrisCount = Math.min(14, Math.floor(8 * scale));
    for (let i = 0; i < debrisCount; i++) {
      const mesh = new THREE.Mesh(this.debrisGeo, this.debrisMat);
      mesh.position.copy(pos);
      const vel = new THREE.Vector3(
        Math.random() - 0.5,
        Math.random() - 0.5,
        Math.random() - 0.5,
      )
        .normalize()
        .multiplyScalar((14 + Math.random() * 28) * scale);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        velocity: vel,
        life: 0.75 + Math.random() * 0.65,
        maxLife: 1.4,
        scaleStart: 0.85 * scale,
        scaleEnd: 0.08,
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9,
        ),
      });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        if (pt.mesh instanceof THREE.Mesh && pt.mesh.material !== this.debrisMat) {
          (pt.mesh.material as THREE.Material).dispose();
        }
        this.particles.splice(i, 1);
        continue;
      }
      const t = 1 - pt.life / pt.maxLife;
      pt.mesh.position.addScaledVector(pt.velocity, dt);
      pt.velocity.multiplyScalar(Math.exp(-1.5 * dt));
      const sc = THREE.MathUtils.lerp(pt.scaleStart, pt.scaleEnd, t);
      pt.mesh.scale.setScalar(sc);
      if (pt.spin) {
        pt.mesh.rotation.x += pt.spin.x * dt;
        pt.mesh.rotation.y += pt.spin.y * dt;
        pt.mesh.rotation.z += pt.spin.z * dt;
      }
      if (pt.mesh instanceof THREE.Mesh && pt.mesh.material !== this.debrisMat) {
        (pt.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t);
      }
    }
  }

  private updateFlashes(dt: number): void {
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.scene.remove(f.light);
        this.flashes.splice(i, 1);
      } else {
        f.light.intensity = f.maxIntensity * (f.life / f.maxLife);
      }
    }
  }

  private buildRadarBlips(): RadarBlip[] {
    const blips: RadarBlip[] = [];
    const range = 175;
    _invQuat.copy(this.shipQuat).invert();

    const addBlip = (worldPos: THREE.Vector3, kind: RadarBlip['kind']) => {
      _v1.subVectors(worldPos, this.shipPos).applyQuaternion(_invQuat);
      const len = _v1.length();
      const scale = len > range ? range / len : 1;
      blips.push({
        x: (_v1.x * scale) / range,
        z: (_v1.z * scale) / range,
        y: THREE.MathUtils.clamp((_v1.y * scale) / range, -1, 1),
        kind,
      });
    };

    for (const s of this.sectors) {
      if (s.alive) addBlip(s.position, 'core');
    }
    if (this.gateOpen) {
      addBlip(_v2.set(0, 0, 0), 'gate');
    }
    for (const e of this.enemies) {
      addBlip(e.position, 'enemy');
    }
    for (const pk of this.pickups) {
      if (pk.alive && pk.position.distanceTo(this.shipPos) < 120) {
        addBlip(pk.position, 'pickup');
      }
    }
    return blips;
  }

  private buildTargetIndicators(): TargetIndicator[] {
    const indicators: TargetIndicator[] = [];
    const projectPoint = (
      id: string,
      label: string,
      pos: THREE.Vector3,
      kind: 'core' | 'gate',
      hpRatio?: number,
    ) => {
      const distance = pos.distanceTo(this.shipPos);
      _proj.copy(pos).project(this.camera);

      const behind = _proj.z > 1;
      let sx = (_proj.x + 1) * 0.5;
      let sy = (1 - _proj.y) * 0.5;

      if (behind) {
        sx = 1 - sx;
        sy = 1 - sy;
      }

      const margin = 0.08;
      const onScreen = !behind && sx > margin && sx < 1 - margin && sy > margin && sy < 1 - margin;

      if (!onScreen) {
        // Clamp vector to crisp inner elliptical boundary so chevrons guide pitch/yaw cleanly
        const dx = sx - 0.5;
        const dy = sy - 0.5;
        const angle = Math.atan2(dy, dx);
        sx = 0.5 + Math.cos(angle) * 0.42;
        sy = 0.5 + Math.sin(angle) * 0.39;
      }

      indicators.push({
        id,
        label,
        distance: Math.round(distance),
        screenX: sx,
        screenY: sy,
        onScreen,
        kind,
        hpRatio,
      });
    };

    for (const s of this.sectors) {
      if (s.alive) {
        projectPoint(s.id, s.name, s.position, 'core', s.hp / s.maxHp);
      }
    }
    if (this.gateOpen) {
      projectPoint('gate', 'Extraction Gate', _v2.set(0, 0, 0), 'gate');
    }
    return indicators;
  }

  private emitHud(): void {
    const coresDestroyed = this.sectors.filter((s) => !s.alive).length;
    _forward.set(0, 0, -1).applyQuaternion(this.shipQuat);
    _right.set(1, 0, 0).applyQuaternion(this.shipQuat);

    const headingDeg =
      ((Math.atan2(_forward.x, -_forward.z) * 180) / Math.PI + 360) % 360;
    const pitchDeg = Math.asin(THREE.MathUtils.clamp(_forward.y, -1, 1)) * (180 / Math.PI);
    const rollDeg = Math.asin(THREE.MathUtils.clamp(_right.y, -1, 1)) * (180 / Math.PI);

    this.onHudUpdate({
      phase: this.phase,
      shield: Math.round(this.shield),
      maxShield: this.maxShield,
      energy: Math.round(this.energy),
      maxEnergy: this.maxEnergy,
      missiles: this.missiles,
      maxMissiles: this.maxMissiles,
      speed: Math.round(this.shipVel.length()),
      boostCharge: this.boostCharge,
      boosting: this.boosting,
      coresDestroyed,
      coresTotal: this.sectors.length,
      gateOpen: this.gateOpen,
      dronesDestroyed: this.dronesDestroyed,
      score: this.score,
      bestScore: Math.max(this.score, this.progress.bestScore),
      sector: this.sectorNumber,
      sectorName: this.sectorName,
      elapsedTime: this.elapsedTime,
      bestTime: this.progress.bestTime,
      rollDeg,
      pitchDeg,
      headingDeg,
      headlightOn: this.headlightOn,
      pointerLocked: this.pointerLocked,
      damageFlash: this.damageFlash,
      pickupFlash: this.pickupFlash,
      pickupFlashAlpha: this.pickupFlashAlpha,
      hitMarker: this.hitMarker,
      lockOnTarget: this.lockOnActive,
      noticeText: this.noticeText,
      noticeAlpha: Math.min(1, this.noticeAlpha),
      radarBlips: this.phase === GamePhase.Playing ? this.buildRadarBlips() : [],
      targets: this.phase === GamePhase.Playing ? this.buildTargetIndicators() : [],
      weaponHeat: this.weaponHeat,
      hullWarning: this.shield <= 30,
      flightMode: this.settings.flightMode,
      autoLeveling: this.autoLevelingNow,
      trainingSteps: this.trainingSteps.map((s) => ({ ...s })),
      trainingComplete: this.trainingComplete,
      targetInfo:
        this.lastHitEnemy && this.enemies.includes(this.lastHitEnemy)
          ? {
              label:
                this.lastHitEnemy.kind === EnemyKind.Driller
                  ? 'Heavy Driller'
                  : this.lastHitEnemy.kind === EnemyKind.Turret
                    ? 'Laser Turret'
                    : 'Stinger Drone',
              hp: Math.max(0, Math.round(this.lastHitEnemy.hp)),
              maxHp: this.lastHitEnemy.maxHp,
            }
          : this.lastHitCore && this.lastHitCore.alive
            ? {
                label: this.lastHitCore.name,
                hp: Math.max(0, Math.round(this.lastHitCore.hp)),
                maxHp: this.lastHitCore.maxHp,
              }
            : null,
    });
  }

  dispose(): void {
    this.disposed = true;
    this.cancelScheduledFrame();

    window.removeEventListener('resize', this.handleResizeBound);
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    window.removeEventListener('mousemove', this.handleMouseMoveBound);
    this.renderer.domElement.removeEventListener('mousedown', this.handleMouseDownBound);
    window.removeEventListener('mouseup', this.handleMouseUpBound);
    this.renderer.domElement.removeEventListener('contextmenu', this.handleContextMenuBound);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChangeBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestoredBound);

    this.clearEntities();
    this.boltGeoPlayer.dispose();
    this.boltGeoEnemy.dispose();
    this.missileGeo.dispose();
    this.debrisGeo.dispose();
    this.debrisMat.dispose();
    this.ringWaveGeo.dispose();
    this.boltMatPlayer.dispose();
    this.boltMatEnemy.dispose();
    this.boltMatDriller.dispose();
    this.missileMat.dispose();
    this.sparkMatCyan.dispose();
    this.sparkMatAmber.dispose();
    this.sparkMatRed.dispose();
    this.smokeMat.dispose();
    this.cockpit.cannonGlowMat.dispose();
    this.mats.dispose();
    this.tex.dispose();
    this.sound.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
