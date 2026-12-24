import * as THREE from 'three';
import {
  buildExtractionGate,
  buildGuideRing,
  buildReactorPylon,
  type ExtractionGateModel,
  type ReactorModel,
  type SharedMaterials,
} from './models';
import type { ProceduralTextureSet } from './textures';
import { getSectorMap, type SectorLayoutId } from './types';

export interface SphereCollider {
  center: THREE.Vector3;
  radius: number;
}

export interface BoxCollider {
  min: THREE.Vector3;
  max: THREE.Vector3;
}

export interface SectorInfo {
  id: string;
  name: string;
  position: THREE.Vector3;
  reactor: ReactorModel;
}

export interface WorldTheme {
  background: number;
  fogColor: number;
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  keyColor: number;
  keyIntensity: number;
  rimColor: number;
  rimIntensity: number;
}

export interface BuiltWorld {
  group: THREE.Group;
  layoutId: SectorLayoutId;
  sectorName: string;
  domeRadiusXZ: number;
  domeRadiusY: number;
  colliders: SphereCollider[];
  boxColliders: BoxCollider[];
  sectors: SectorInfo[];
  gate: ExtractionGateModel;
  guideRings: THREE.Group[];
  dustPoints: THREE.Points;
  dustBasePos: Float32Array;
  turretSpawns: Array<{ pos: THREE.Vector3; normal: THREE.Vector3 }>;
  droneSpawns: THREE.Vector3[];
  pickupSpawns: Array<{ pos: THREE.Vector3; kind: 'shield' | 'energy' | 'missile' }>;
  playerSpawnPos: THREE.Vector3;
  playerSpawnYaw: number;
  theme: WorldTheme;
  constrainPoint: (pos: THREE.Vector3, radius: number, outNormal: THREE.Vector3) => boolean;
  update?: (simTime: number, dt: number) => void;
  dispose: () => void;
}

// Deterministic pseudo-random helper
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth 3D trig harmonic displacement for organic cavern rock faces
function rockNoise(x: number, y: number, z: number): number {
  return (
    Math.sin(x * 0.032 + y * 0.041) * Math.cos(z * 0.029 - y * 0.02) * 0.5 +
    Math.sin(z * 0.068 + x * 0.055) * 0.28 +
    Math.cos(y * 0.095 - x * 0.044 + z * 0.031) * 0.22
  );
}

// Procedural molten magma texture for Geothermal Smelter floor
function createMagmaTexture(seed: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = makeRng(seed);

  ctx.fillStyle = '#1d0905';
  ctx.fillRect(0, 0, size, size);

  // Glowing molten pools
  for (let i = 0; i < 48; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 16 + rng() * 44;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, rng() > 0.35 ? 'rgba(255, 200, 72, 0.92)' : 'rgba(255, 110, 22, 0.85)');
    grad.addColorStop(0.45, 'rgba(220, 58, 8, 0.55)');
    grad.addColorStop(1, 'rgba(28, 8, 4, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dark cooled basalt crust veins
  ctx.strokeStyle = 'rgba(20, 8, 5, 0.78)';
  for (let i = 0; i < 36; i++) {
    ctx.lineWidth = 3 + rng() * 9;
    ctx.beginPath();
    let x = rng() * size;
    let y = rng() * size;
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rng() - 0.5) * 68;
      y += (rng() - 0.5) * 68;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Hot bright fissure lines
  ctx.strokeStyle = 'rgba(255, 224, 120, 0.65)';
  for (let i = 0; i < 20; i++) {
    ctx.lineWidth = 1.5 + rng() * 2;
    ctx.beginPath();
    let x = rng() * size;
    let y = rng() * size;
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (rng() - 0.5) * 52;
      y += (rng() - 0.5) * 52;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const canvasTex = new THREE.CanvasTexture(canvas);
  canvasTex.wrapS = THREE.RepeatWrapping;
  canvasTex.wrapT = THREE.RepeatWrapping;
  canvasTex.repeat.set(5, 5);
  canvasTex.colorSpace = THREE.SRGBColorSpace;
  return canvasTex;
}

function createDust(
  rng: () => number,
  count: number,
  colorHex: number,
  glowSprite: THREE.Texture,
  size: number,
  opacity: number,
  placeFn: (i: number, out: { x: number; y: number; z: number }) => void,
  disposables: Array<{ dispose: () => void }>,
): { points: THREE.Points; basePos: Float32Array } {
  const dustPos = new Float32Array(count * 3);
  const dustBasePos = new Float32Array(count * 3);
  const tmp = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < count; i++) {
    placeFn(i, tmp);
    dustPos[i * 3] = dustBasePos[i * 3] = tmp.x;
    dustPos[i * 3 + 1] = dustBasePos[i * 3 + 1] = tmp.y;
    dustPos[i * 3 + 2] = dustBasePos[i * 3 + 2] = tmp.z;
  }
  // Consume rng once to keep lint clean when caller omits rng inside closure
  void rng;
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: colorHex,
    size,
    map: glowSprite,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  disposables.push(dustGeo, dustMat);
  const points = new THREE.Points(dustGeo, dustMat);
  points.frustumCulled = false;
  return { points, basePos: dustBasePos };
}

function addGuideRun(
  from: THREE.Vector3,
  to: THREE.Vector3,
  count: number,
  mats: SharedMaterials,
  group: THREE.Group,
  guideRings: THREE.Group[],
  startFrac = 0.28,
  endFrac = 0.72,
  radius = 13.5,
): void {
  for (let r = 0; r < count; r++) {
    const t = count === 1 ? (startFrac + endFrac) * 0.5 : startFrac + ((endFrac - startFrac) * r) / (count - 1);
    const pos = new THREE.Vector3().lerpVectors(from, to, t);
    const isLast = r === count - 1;
    const ring = buildGuideRing(isLast ? radius + 1.5 : radius, mats, isLast ? mats.amberGlow : mats.cyanGlow);
    ring.position.copy(pos);
    ring.lookAt(to);
    group.add(ring);
    guideRings.push(ring);
  }
}

function cloneRockMaterial(
  tex: ProceduralTextureSet,
  repeatX: number,
  repeatY: number,
  disposables: Array<{ dispose: () => void }>,
  roughness = 0.92,
  metalness = 0.08,
): THREE.MeshStandardMaterial {
  const map = tex.rockMap.clone();
  map.needsUpdate = true;
  map.repeat.set(repeatX, repeatY);
  const normal = tex.rockNormal.clone();
  normal.needsUpdate = true;
  normal.repeat.set(repeatX, repeatY);
  const rough = tex.rockRoughness.clone();
  rough.needsUpdate = true;
  rough.repeat.set(repeatX, repeatY);
  disposables.push(map, normal, rough);

  const mat = new THREE.MeshStandardMaterial({
    map,
    normalMap: normal,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughnessMap: rough,
    roughness,
    metalness,
    vertexColors: true,
    side: THREE.BackSide,
  });
  disposables.push(mat);
  return mat;
}

export function buildCavernWorld(
  tex: ProceduralTextureSet,
  mats: SharedMaterials,
  sectorNum: number,
): BuiltWorld {
  const mapDef = getSectorMap(sectorNum);
  switch (mapDef.id) {
    case 'silo':
      return buildQuarrySilo(tex, mats, sectorNum, mapDef.name);
    case 'twin_lobes':
      return buildTwinOreLobes(tex, mats, sectorNum, mapDef.name);
    case 'maze':
      return buildDriftMaze(tex, mats, sectorNum, mapDef.name);
    case 'smelter':
      return buildMagmaSmelter(tex, mats, sectorNum, mapDef.name);
    case 'basin':
    default:
      return buildExtractionBasin(tex, mats, sectorNum, mapDef.name);
  }
}

// =============================================================================
// SECTOR 1: CENTRAL EXTRACTION BASIN (Open basalt dome + 4 pillars + skylight)
// =============================================================================
function buildExtractionBasin(
  tex: ProceduralTextureSet,
  mats: SharedMaterials,
  sectorSeed: number,
  sectorName: string,
): BuiltWorld {
  const group = new THREE.Group();
  const rng = makeRng(1337 + sectorSeed * 97);
  const colliders: SphereCollider[] = [];
  const boxColliders: BoxCollider[] = [];
  const guideRings: THREE.Group[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const domeRadiusXZ = 248;
  const domeRadiusY = 112;

  const cavernMat = cloneRockMaterial(tex, 16, 10, disposables);
  const domeGeo = new THREE.SphereGeometry(1, 56, 36);
  const posAttr = domeGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const nx = posAttr.getX(i);
    const ny = posAttr.getY(i);
    const nz = posAttr.getZ(i);

    let x = nx * domeRadiusXZ;
    let y = ny * domeRadiusY;
    let z = nz * domeRadiusXZ;

    const n = rockNoise(x, y, z);
    const floorFlatten = ny < -0.55 ? 0.86 : 1.0;
    const disp = 1.0 + n * 0.075;
    x *= disp;
    z *= disp;
    y *= disp * floorFlatten;
    posAttr.setXYZ(i, x, y, z);

    const hT = THREE.MathUtils.clamp((ny + 1) * 0.5, 0, 1);
    tmpColor.setRGB(
      0.52 + (1 - hT) * 0.22 + n * 0.08,
      0.58 + hT * 0.08 + n * 0.06,
      0.66 + hT * 0.2 + n * 0.05,
    );
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  domeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  domeGeo.computeVertexNormals();
  disposables.push(domeGeo);
  group.add(new THREE.Mesh(domeGeo, cavernMat));

  const floorRockMat = new THREE.MeshStandardMaterial({
    color: 0x263140,
    map: tex.rockMap,
    normalMap: tex.rockNormal,
    roughnessMap: tex.rockRoughness,
    roughness: 0.9,
    metalness: 0.12,
  });
  disposables.push(floorRockMat);

  const gate = buildExtractionGate(mats);
  gate.group.position.set(0, 0, 0);
  group.add(gate.group);

  // 4 giant vertical refinery pillars framing the central cavern
  const pillarPositions: Array<[number, number, number]> = [
    [-46, 0, -46],
    [46, 0, -46],
    [-46, 0, 46],
    [46, 0, 46],
  ];
  const pillarGeo = new THREE.CylinderGeometry(5.5, 7.2, 230, 8);
  const collarGeo = new THREE.CylinderGeometry(7.8, 7.8, 3.6, 8);
  disposables.push(pillarGeo, collarGeo);

  for (const [px, py, pz] of pillarPositions) {
    const pGroup = new THREE.Group();
    pGroup.position.set(px, py, pz);
    pGroup.add(new THREE.Mesh(pillarGeo, mats.hullDark));
    for (const cy of [-52, -16, 20, 56]) {
      const collar = new THREE.Mesh(collarGeo, cy === -16 ? mats.hazard : mats.hullSteel);
      collar.position.y = cy;
      pGroup.add(collar);
    }
    for (let y = -80; y <= 80; y += 11) {
      colliders.push({ center: new THREE.Vector3(px, y, pz), radius: 6.4 });
    }
    group.add(pGroup);
  }

  // Overhead skylight aperture ring
  const skyRing = new THREE.Mesh(new THREE.TorusGeometry(32, 3.4, 10, 24), mats.hullDark);
  skyRing.rotation.x = Math.PI / 2;
  skyRing.position.y = 86;
  group.add(skyRing);
  const skyGlow = new THREE.Mesh(
    new THREE.CircleGeometry(29.5, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffd7a3,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.35,
    }),
  );
  skyGlow.rotation.x = Math.PI / 2;
  skyGlow.position.y = 87.5;
  group.add(skyGlow);

  const sectorConfigs = [
    { id: 'north', name: 'Reactor Well', pos: new THREE.Vector3(0, 18, -148) },
    { id: 'east', name: 'Crystal Basin', pos: new THREE.Vector3(148, -14, 0) },
    { id: 'south', name: 'Cargo Drydock', pos: new THREE.Vector3(0, 10, 148) },
    { id: 'west', name: 'Deep Quarry', pos: new THREE.Vector3(-148, -22, 0) },
  ];

  const sectors: SectorInfo[] = [];
  const turretSpawns: Array<{ pos: THREE.Vector3; normal: THREE.Vector3 }> = [];
  const droneSpawns: THREE.Vector3[] = [];
  const pickupSpawns: Array<{ pos: THREE.Vector3; kind: 'shield' | 'energy' | 'missile' }> = [];
  const origin = new THREE.Vector3(0, 0, 0);

  for (let sIdx = 0; sIdx < sectorConfigs.length; sIdx++) {
    const cfg = sectorConfigs[sIdx];
    const reactor = buildReactorPylon(mats);
    reactor.group.position.copy(cfg.pos);
    group.add(reactor.group);
    sectors.push({ id: cfg.id, name: cfg.name, position: cfg.pos.clone(), reactor });

    addGuideRun(origin, cfg.pos, 3, mats, group, guideRings, 0.38, 0.78, 13.5);

    const supportHeight = Math.max(8, cfg.pos.y + domeRadiusY * 0.85);
    const supportGeo = new THREE.CylinderGeometry(3.8, 6.2, supportHeight, 8);
    disposables.push(supportGeo);
    const support = new THREE.Mesh(supportGeo, mats.hullDark);
    support.position.set(cfg.pos.x, cfg.pos.y - 9.2 - supportHeight / 2, cfg.pos.z);
    group.add(support);

    const dCount = 3 + Math.min(2, Math.floor((sectorSeed - 1) / 2));
    for (let d = 0; d < dCount; d++) {
      const a = (d * Math.PI * 2) / dCount + rng() * 0.6;
      const rad = 24 + rng() * 20;
      const dy = (rng() - 0.5) * 26;
      droneSpawns.push(new THREE.Vector3(cfg.pos.x + Math.cos(a) * rad, cfg.pos.y + dy, cfg.pos.z + Math.sin(a) * rad));
    }

    const dir = cfg.pos.clone().normalize();
    for (const side of [-1, 1]) {
      const perp = new THREE.Vector3(-dir.z * side, 0, dir.x * side);
      const tPos = cfg.pos.clone().addScaledVector(perp, 24).addScaledVector(dir, -12);
      tPos.y += side * 12;
      turretSpawns.push({ pos: tPos, normal: dir.clone().negate() });
      const mountGeo = new THREE.CylinderGeometry(2.2, 3.2, 16, 6);
      disposables.push(mountGeo);
      const mount = new THREE.Mesh(mountGeo, mats.matteCarbon);
      mount.position.set(tPos.x, tPos.y - 9, tPos.z);
      group.add(mount);
    }

    pickupSpawns.push({
      pos: cfg.pos.clone().multiplyScalar(0.55).add(new THREE.Vector3(0, -4, 0)),
      kind: sIdx % 2 === 0 ? 'energy' : 'shield',
    });
    pickupSpawns.push({
      pos: cfg.pos.clone().addScaledVector(dir, 22).add(new THREE.Vector3(0, 6, 0)),
      kind: 'missile',
    });
  }

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + 0.4;
    droneSpawns.push(new THREE.Vector3(Math.cos(a) * 68, (rng() - 0.5) * 28, Math.sin(a) * 68));
  }
  pickupSpawns.push({ pos: new THREE.Vector3(0, -14, 34), kind: 'missile' });
  pickupSpawns.push({ pos: new THREE.Vector3(24, 8, -24), kind: 'shield' });
  pickupSpawns.push({ pos: new THREE.Vector3(-24, 8, 24), kind: 'energy' });

  // Instanced rock monoliths
  const rockGeo = new THREE.IcosahedronGeometry(1, 2);
  const rPos = rockGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    const vz = rPos.getZ(i);
    const bump = 1.0 + Math.sin(vx * 3.1 + vy * 2.4) * 0.18 + Math.cos(vz * 2.9 - vx * 1.9) * 0.14;
    rPos.setXYZ(i, vx * bump, vy * bump * 0.88, vz * bump);
  }
  rockGeo.computeVertexNormals();
  disposables.push(rockGeo);

  const rockCount = 46;
  const rockInst = new THREE.InstancedMesh(rockGeo, floorRockMat, rockCount);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  let placedRocks = 0;
  let attempts = 0;
  while (placedRocks < rockCount && attempts < 500) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    const dist = 68 + rng() * 145;
    const rx = Math.cos(angle) * dist;
    const rz = Math.sin(angle) * dist;
    const ry = (rng() - 0.5) * 110;
    const scale = 6 + rng() * 12;
    const candidate = new THREE.Vector3(rx, ry, rz);
    if (candidate.length() < 52) continue;
    let blocked = false;
    for (const s of sectorConfigs) {
      if (candidate.distanceTo(s.pos) < scale + 28) {
        blocked = true;
        break;
      }
    }
    if ((Math.abs(rx) < scale + 18 || Math.abs(rz) < scale + 18) && dist < 165) blocked = true;
    if (blocked) continue;
    dummy.position.set(rx, ry, rz);
    dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
    dummy.scale.set(scale * (0.85 + rng() * 0.35), scale * (0.8 + rng() * 0.4), scale * (0.85 + rng() * 0.35));
    dummy.updateMatrix();
    rockInst.setMatrixAt(placedRocks, dummy.matrix);
    const shade = 0.72 + rng() * 0.42;
    tint.setRGB(shade, shade * 0.98, shade * 1.05);
    rockInst.setColorAt(placedRocks, tint);
    colliders.push({ center: candidate, radius: scale * 0.92 });
    placedRocks++;
  }
  rockInst.count = placedRocks;
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  group.add(rockInst);

  // Instanced blue crystal ore clusters
  const crystalGeo = new THREE.ConeGeometry(1.1, 6.4, 5);
  crystalGeo.translate(0, 2.2, 0);
  disposables.push(crystalGeo);
  const crystalCount = 68;
  const crystalInst = new THREE.InstancedMesh(crystalGeo, mats.crystal, crystalCount);
  for (let i = 0; i < crystalCount; i++) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    if (i < 34) {
      const a = rng() * Math.PI * 2;
      const d = 18 + rng() * 58;
      cx = 148 + Math.cos(a) * d;
      cz = Math.sin(a) * d;
      cy = -36 + rng() * 48;
    } else {
      const a = rng() * Math.PI * 2;
      const d = 135 + rng() * 88;
      cx = Math.cos(a) * d;
      cz = Math.sin(a) * d;
      cy = (rng() - 0.5) * 95;
    }
    dummy.position.set(cx, cy, cz);
    dummy.rotation.set((rng() - 0.5) * 1.4, rng() * Math.PI * 2, (rng() - 0.5) * 1.4);
    const cs = 0.8 + rng() * 2.1;
    dummy.scale.set(cs, cs * (1.1 + rng() * 0.9), cs);
    dummy.updateMatrix();
    crystalInst.setMatrixAt(i, dummy.matrix);
    crystalInst.setColorAt(i, new THREE.Color().setHSL(0.53 + (rng() - 0.5) * 0.08, 0.85, 0.62));
  }
  crystalInst.instanceMatrix.needsUpdate = true;
  if (crystalInst.instanceColor) crystalInst.instanceColor.needsUpdate = true;
  crystalInst.computeBoundingSphere();
  group.add(crystalInst);

  const dust = createDust(
    rng,
    900,
    0xaad4ff,
    tex.glowSprite,
    0.72,
    0.55,
    (_i, out) => {
      const a = rng() * Math.PI * 2;
      const rad = Math.sqrt(rng()) * 215;
      out.x = Math.cos(a) * rad;
      out.y = (rng() - 0.5) * 145;
      out.z = Math.sin(a) * rad;
    },
    disposables,
  );
  group.add(dust.points);

  const rxBound = domeRadiusXZ * 0.9;
  const ryBound = domeRadiusY * 0.8;

  return {
    group,
    layoutId: 'basin',
    sectorName,
    domeRadiusXZ,
    domeRadiusY,
    colliders,
    boxColliders,
    sectors,
    gate,
    guideRings,
    dustPoints: dust.points,
    dustBasePos: dust.basePos,
    turretSpawns,
    droneSpawns,
    pickupSpawns,
    playerSpawnPos: new THREE.Vector3(0, 6, 62),
    playerSpawnYaw: 0,
    theme: {
      background: 0x090f18,
      fogColor: 0x0b1320,
      fogDensity: 0.0042,
      hemiSky: 0x6394c8,
      hemiGround: 0x2f2119,
      hemiIntensity: 0.92,
      keyColor: 0xffdfb0,
      keyIntensity: 1.45,
      rimColor: 0x4f84bd,
      rimIntensity: 0.65,
    },
    constrainPoint: (pos, radius, outNormal) => {
      const rx = rxBound - radius;
      const ry = ryBound - radius;
      const ex = pos.x / rx;
      const ey = pos.y / ry;
      const ez = pos.z / rx;
      const ellipLen = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (ellipLen > 1) {
        pos.set((ex / ellipLen) * rx, (ey / ellipLen) * ry, (ez / ellipLen) * rx);
        outNormal.set(-ex / rx, -ey / ry, -ez / rx).normalize();
        return true;
      }
      return false;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

// =============================================================================
// SECTOR 2: QUARRY SILO (Tall vertical strip-mine shaft with stacked benches)
// =============================================================================
function buildQuarrySilo(
  tex: ProceduralTextureSet,
  mats: SharedMaterials,
  sectorSeed: number,
  sectorName: string,
): BuiltWorld {
  const group = new THREE.Group();
  const rng = makeRng(4207 + sectorSeed * 131);
  const colliders: SphereCollider[] = [];
  const boxColliders: BoxCollider[] = [];
  const guideRings: THREE.Group[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const innerRadius = 116;
  const halfHeight = 124;

  // Stepped terraced excavation cylinder wall
  const siloMat = cloneRockMaterial(tex, 18, 12, disposables, 0.94, 0.06);
  const wallGeo = new THREE.CylinderGeometry(126, 126, halfHeight * 2 + 24, 48, 28, true);
  const posAttr = wallGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const r = Math.hypot(vx, vz) || 1;
    // Stepped strip-mine excavation benches every ~40m vertically
    const stepWave = Math.sin((vy / 42) * Math.PI * 2);
    const bench = stepWave * 6.5 + Math.sin(vy * 0.25) * 1.4;
    const n = rockNoise(vx * 0.8, vy * 0.5, vz * 0.8) * 5.2;
    const targetR = r + bench + n;
    posAttr.setXYZ(i, (vx / r) * targetR, vy, (vz / r) * targetR);

    // Warm ochre/rusty sandstone strata grading darker near bottom pit
    const hT = THREE.MathUtils.clamp((vy + halfHeight) / (halfHeight * 2), 0, 1);
    const strata = 0.08 * Math.sin(vy * 0.22);
    tmpColor.setRGB(
      0.58 + hT * 0.22 + strata,
      0.46 + hT * 0.16 + strata * 0.8,
      0.34 + hT * 0.12 + strata * 0.4,
    );
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  wallGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  wallGeo.computeVertexNormals();
  disposables.push(wallGeo);
  group.add(new THREE.Mesh(wallGeo, siloMat));

  // Top daylight cap deck & bottom ore sump deck
  const capGeo = new THREE.CircleGeometry(134, 32);
  disposables.push(capGeo);
  const topCap = new THREE.Mesh(capGeo, mats.hullDark);
  topCap.rotation.x = Math.PI / 2;
  topCap.position.y = halfHeight + 6;
  group.add(topCap);

  const skyApertureMat = new THREE.MeshBasicMaterial({
    color: 0xffe4b3,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  });
  const skyApertureGeo = new THREE.CircleGeometry(48, 24);
  disposables.push(skyApertureMat, skyApertureGeo);
  const skyAperture = new THREE.Mesh(skyApertureGeo, skyApertureMat);
  skyAperture.rotation.x = Math.PI / 2;
  skyAperture.position.y = halfHeight + 4.5;
  group.add(skyAperture);

  const botCap = new THREE.Mesh(capGeo, mats.matteCarbon);
  botCap.rotation.x = -Math.PI / 2;
  botCap.position.y = -halfHeight - 6;
  group.add(botCap);

  // Giant horizontal steel bracing rings clinging to the quarry walls + amber strip lamps
  const braceGeo = new THREE.TorusGeometry(116, 2.8, 8, 32);
  const lampRingGeo = new THREE.TorusGeometry(112.5, 0.55, 6, 32);
  const rotatingRings: THREE.Mesh[] = [];
  disposables.push(braceGeo, lampRingGeo);
  for (const ry of [-84, -28, 28, 84]) {
    const brace = new THREE.Mesh(braceGeo, ry === -28 || ry === 28 ? mats.hazard : mats.hullSteel);
    brace.rotation.x = Math.PI / 2;
    brace.position.y = ry;
    group.add(brace);

    const lamp = new THREE.Mesh(lampRingGeo, Math.abs(ry) > 50 ? mats.cyanGlow : mats.amberGlow);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.y = ry + 3;
    group.add(lamp);
  }

  // Slow-turning industrial crane ring midway up the shaft
  const craneRingGeo = new THREE.TorusGeometry(62, 1.5, 8, 24);
  const craneRing = new THREE.Mesh(craneRingGeo, mats.hullSteel);
  craneRing.rotation.x = Math.PI / 2;
  craneRing.position.y = 54;
  group.add(craneRing);
  rotatingRings.push(craneRing);
  disposables.push(craneRingGeo);

  // 4 slender vertical guide cables/pillars framing the central Extraction Gate
  const cableGeo = new THREE.CylinderGeometry(2.1, 2.1, halfHeight * 2 + 16, 8);
  disposables.push(cableGeo);
  const cableCoords: Array<[number, number]> = [
    [-26, -26],
    [26, -26],
    [-26, 26],
    [26, 26],
  ];
  for (const [cx, cz] of cableCoords) {
    const cable = new THREE.Mesh(cableGeo, mats.hullDark);
    cable.position.set(cx, 0, cz);
    group.add(cable);
    for (let y = -108; y <= 108; y += 16) {
      colliders.push({ center: new THREE.Vector3(cx, y, cz), radius: 2.8 });
    }
  }

  // Vertical industrial floodlights inside the silo
  const shaftLightTop = new THREE.PointLight(0xffcf87, 180, 260, 1.2);
  shaftLightTop.position.set(0, 92, 0);
  group.add(shaftLightTop);
  const shaftLightBot = new THREE.PointLight(0x529be0, 110, 200, 1.3);
  shaftLightBot.position.set(0, -88, 0);
  group.add(shaftLightBot);

  const gate = buildExtractionGate(mats);
  gate.group.position.set(0, 0, 0);
  group.add(gate.group);

  // Reactors stacked vertically on alternating wall balconies!
  const sectorConfigs = [
    { id: 'upper_deck', name: 'Upper Deck', pos: new THREE.Vector3(58, 76, -34) },
    { id: 'nw_bench', name: 'NW Quarry Bench', pos: new THREE.Vector3(-62, 26, -30) },
    { id: 'se_bench', name: 'SE Quarry Bench', pos: new THREE.Vector3(60, -26, 36) },
    { id: 'pit_floor', name: 'Deep Sump', pos: new THREE.Vector3(-54, -76, 40) },
  ];

  const sectors: SectorInfo[] = [];
  const turretSpawns: Array<{ pos: THREE.Vector3; normal: THREE.Vector3 }> = [];
  const droneSpawns: THREE.Vector3[] = [];
  const pickupSpawns: Array<{ pos: THREE.Vector3; kind: 'shield' | 'energy' | 'missile' }> = [];

  for (let sIdx = 0; sIdx < sectorConfigs.length; sIdx++) {
    const cfg = sectorConfigs[sIdx];
    const reactor = buildReactorPylon(mats);
    reactor.group.position.copy(cfg.pos);
    group.add(reactor.group);
    sectors.push({ id: cfg.id, name: cfg.name, position: cfg.pos.clone(), reactor });

    // Horizontal cantilevered gantry beam anchoring reactor back to the quarry wall
    const radial = new THREE.Vector3(cfg.pos.x, 0, cfg.pos.z).normalize();
    const beamLen = 58;
    const beamGeo = new THREE.BoxGeometry(6, 3.6, beamLen);
    disposables.push(beamGeo);
    const beam = new THREE.Mesh(beamGeo, mats.hullDark);
    const beamCenter = cfg.pos.clone().addScaledVector(radial, beamLen * 0.5).add(new THREE.Vector3(0, -10, 0));
    beam.position.copy(beamCenter);
    beam.lookAt(cfg.pos.x, cfg.pos.y - 10, cfg.pos.z);
    group.add(beam);

    // Guide ring chain from previous level (or center) spiraling toward each reactor
    const prevPos = sIdx === 0 ? new THREE.Vector3(0, 26, 0) : new THREE.Vector3(0, cfg.pos.y * 0.65, 0);
    addGuideRun(prevPos, cfg.pos, 2, mats, group, guideRings, 0.35, 0.72, 13);

    // Guarding drones
    const dCount = 3 + Math.min(2, Math.floor((sectorSeed - 1) / 2));
    for (let d = 0; d < dCount; d++) {
      const a = (d * Math.PI * 2) / dCount + rng() * 0.6;
      droneSpawns.push(
        new THREE.Vector3(
          cfg.pos.x * 0.75 + Math.cos(a) * 24,
          cfg.pos.y + (rng() - 0.5) * 18,
          cfg.pos.z * 0.75 + Math.sin(a) * 24,
        ),
      );
    }

    // Flanking turrets on the balcony
    for (const side of [-1, 1]) {
      const perp = new THREE.Vector3(-radial.z * side, 0, radial.x * side);
      const tPos = cfg.pos.clone().addScaledVector(perp, 22).add(new THREE.Vector3(0, side * 8, 0));
      turretSpawns.push({ pos: tPos, normal: radial.clone().negate() });
    }

    pickupSpawns.push({
      pos: cfg.pos.clone().addScaledVector(radial, -24).add(new THREE.Vector3(0, 4, 0)),
      kind: sIdx % 3 === 0 ? 'shield' : sIdx % 3 === 1 ? 'energy' : 'missile',
    });
  }

  pickupSpawns.push({ pos: new THREE.Vector3(0, 48, 0), kind: 'energy' });
  pickupSpawns.push({ pos: new THREE.Vector3(0, -48, 0), kind: 'missile' });
  pickupSpawns.push({ pos: new THREE.Vector3(38, 0, 38), kind: 'shield' });

  // Scattered industrial ochre ore boulders protruding from shaft benches
  const rockGeo = new THREE.DodecahedronGeometry(1, 1);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x6b533e,
    map: tex.rockMap,
    normalMap: tex.rockNormal,
    roughness: 0.92,
  });
  disposables.push(rockGeo, rockMat);
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, 28);
  const dummy = new THREE.Object3D();
  let placed = 0;
  for (let i = 0; i < 60 && placed < 28; i++) {
    const a = rng() * Math.PI * 2;
    const rad = 84 + rng() * 24;
    const ry = (rng() - 0.5) * 190;
    const scale = 6 + rng() * 8;
    const cand = new THREE.Vector3(Math.cos(a) * rad, ry, Math.sin(a) * rad);
    if (sectorConfigs.some((s) => cand.distanceTo(s.pos) < scale + 26)) continue;
    dummy.position.copy(cand);
    dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    dummy.scale.set(scale, scale * 0.72, scale);
    dummy.updateMatrix();
    rockInst.setMatrixAt(placed, dummy.matrix);
    colliders.push({ center: cand, radius: scale * 0.85 });
    placed++;
  }
  rockInst.count = placed;
  rockInst.instanceMatrix.needsUpdate = true;
  group.add(rockInst);

  // Dusty ochre floating motes
  const dust = createDust(
    rng,
    800,
    0xffd5a0,
    tex.glowSprite,
    0.78,
    0.48,
    (_i, out) => {
      const a = rng() * Math.PI * 2;
      const rad = Math.sqrt(rng()) * 106;
      out.x = Math.cos(a) * rad;
      out.y = (rng() - 0.5) * 218;
      out.z = Math.sin(a) * rad;
    },
    disposables,
  );
  group.add(dust.points);

  return {
    group,
    layoutId: 'silo',
    sectorName,
    domeRadiusXZ: 132,
    domeRadiusY: 132,
    colliders,
    boxColliders,
    sectors,
    gate,
    guideRings,
    dustPoints: dust.points,
    dustBasePos: dust.basePos,
    turretSpawns,
    droneSpawns,
    pickupSpawns,
    playerSpawnPos: new THREE.Vector3(0, 6, 72),
    playerSpawnYaw: 0,
    theme: {
      background: 0x16100a,
      fogColor: 0x1b130b,
      fogDensity: 0.0044,
      hemiSky: 0xd9a66c,
      hemiGround: 0x2c221b,
      hemiIntensity: 1.0,
      keyColor: 0xffe0ad,
      keyIntensity: 1.55,
      rimColor: 0x5c96cc,
      rimIntensity: 0.72,
    },
    constrainPoint: (pos, radius, outNormal) => {
      let hit = false;
      const maxR = innerRadius - radius;
      const rSq = pos.x * pos.x + pos.z * pos.z;
      outNormal.set(0, 0, 0);
      if (rSq > maxR * maxR) {
        const r = Math.sqrt(rSq);
        pos.x = (pos.x / r) * maxR;
        pos.z = (pos.z / r) * maxR;
        outNormal.x -= pos.x / maxR;
        outNormal.z -= pos.z / maxR;
        hit = true;
      }
      const maxY = halfHeight - radius;
      if (pos.y > maxY) {
        pos.y = maxY;
        outNormal.y -= 1;
        hit = true;
      } else if (pos.y < -maxY) {
        pos.y = -maxY;
        outNormal.y += 1;
        hit = true;
      }
      if (hit) outNormal.normalize();
      return hit;
    },
    update: (_simTime, dt) => {
      for (const ring of rotatingRings) {
        ring.rotation.z += dt * 0.14;
      }
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

// =============================================================================
// SECTOR 3: TWIN ORE LOBES (Two distinct caverns + lit steel bore tunnel)
// =============================================================================
function buildTwinOreLobes(
  tex: ProceduralTextureSet,
  mats: SharedMaterials,
  sectorSeed: number,
  sectorName: string,
): BuiltWorld {
  const group = new THREE.Group();
  const rng = makeRng(7813 + sectorSeed * 109);
  const colliders: SphereCollider[] = [];
  const boxColliders: BoxCollider[] = [];
  const guideRings: THREE.Group[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const lobeOffset = 118;
  const lobeRx = 96;
  const lobeRy = 80;
  const lobeRz = 94;
  const tunnelRadius = 25;
  const tunnelHalfLen = 58;

  // Build West & East sculpted cavern shells with open archways facing x=0
  const buildLobeShell = (sign: -1 | 1, warm: boolean) => {
    const mat = cloneRockMaterial(tex, 12, 8, disposables);
    const geo = new THREE.SphereGeometry(1, 44, 28);
    const p = geo.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(p.count * 3);
    const c = new THREE.Color();

    for (let i = 0; i < p.count; i++) {
      const nx = p.getX(i);
      const ny = p.getY(i);
      const nz = p.getZ(i);

      let lx = nx * lobeRx;
      let ly = ny * lobeRy;
      let lz = nz * lobeRz;

      const n = rockNoise(lx + sign * lobeOffset, ly, lz);
      const disp = 1.0 + n * 0.08;
      lx *= disp;
      ly *= disp;
      lz *= disp;

      // Flare open the inner-facing mouth so the bore tunnel connects seamlessly
      const facingInner = sign < 0 ? nx > 0.55 : nx < -0.55;
      if (facingInner) {
        const ryz = Math.hypot(ly, lz);
        const minMouth = tunnelRadius + 4.5;
        if (ryz < minMouth) {
          const factor = ryz > 0.01 ? minMouth / ryz : 1;
          if (ryz > 0.01) {
            ly *= factor;
            lz *= factor;
          } else {
            ly = minMouth;
          }
        }
        // Pull mouth rim slightly inward to dock snugly with the bulkhead collar
        lx = sign < 0 ? Math.min(lx, lobeOffset - tunnelHalfLen + 10) : Math.max(lx, -(lobeOffset - tunnelHalfLen + 10));
      }

      p.setXYZ(i, lx + sign * lobeOffset, ly, lz);

      const hT = THREE.MathUtils.clamp((ny + 1) * 0.5, 0, 1);
      if (warm) {
        c.setRGB(0.68 + (1 - hT) * 0.18 + n * 0.07, 0.48 + hT * 0.1 + n * 0.05, 0.34 + hT * 0.1);
      } else {
        c.setRGB(0.38 + (1 - hT) * 0.12 + n * 0.05, 0.56 + hT * 0.14 + n * 0.06, 0.72 + hT * 0.18);
      }
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    disposables.push(geo);
    group.add(new THREE.Mesh(geo, mat));
  };

  buildLobeShell(-1, false); // West Lobe (cool teal/crystal)
  buildLobeShell(1, true); // East Lobe (warm ochre/ore)

  // Central steel-ribbed bore tunnel linking the two lobes
  const tunnelGeo = new THREE.CylinderGeometry(tunnelRadius + 2.5, tunnelRadius + 2.5, tunnelHalfLen * 2 + 12, 24, 1, true);
  tunnelGeo.rotateZ(Math.PI / 2);
  const tunnelMat = new THREE.MeshStandardMaterial({
    color: 0x2a3441,
    map: tex.metalMap,
    normalMap: tex.metalNormal,
    roughness: 0.72,
    metalness: 0.45,
    side: THREE.BackSide,
  });
  disposables.push(tunnelGeo, tunnelMat);
  group.add(new THREE.Mesh(tunnelGeo, tunnelMat));

  // Structural ribs & glowing portal collars along the bore tunnel
  const ribGeo = new THREE.TorusGeometry(tunnelRadius + 1.2, 2.1, 8, 24);
  const collarGeo = new THREE.TorusGeometry(tunnelRadius + 3.2, 4.2, 8, 24);
  const stripGeo = new THREE.TorusGeometry(tunnelRadius + 0.1, 0.55, 6, 24);
  disposables.push(ribGeo, collarGeo, stripGeo);

  for (let tx = -tunnelHalfLen; tx <= tunnelHalfLen; tx += 19) {
    const isEnd = Math.abs(Math.abs(tx) - tunnelHalfLen) < 5;
    const rib = new THREE.Mesh(isEnd ? collarGeo : ribGeo, isEnd ? mats.hazard : mats.hullSteel);
    rib.rotation.y = Math.PI / 2;
    rib.position.x = tx;
    group.add(rib);

    if (Math.abs(tx) > 8) {
      const strip = new THREE.Mesh(stripGeo, tx < 0 ? mats.cyanGlow : mats.amberGlow);
      strip.rotation.y = Math.PI / 2;
      strip.position.x = tx;
      group.add(strip);
    }
  }

  // Distinct lobe mood lighting (cool cyan West vs warm amber East)
  const westLight = new THREE.PointLight(0x38bdf8, 170, 220, 1.15);
  westLight.position.set(-lobeOffset, 22, 0);
  group.add(westLight);

  const eastLight = new THREE.PointLight(0xffa94d, 180, 220, 1.15);
  eastLight.position.set(lobeOffset, 22, 0);
  group.add(eastLight);

  // Extraction Gate sits right inside the bore tunnel, perpendicular to tunnel axis!
  const gate = buildExtractionGate(mats);
  gate.group.position.set(0, 0, 0);
  gate.group.rotation.y = Math.PI / 2;
  group.add(gate.group);

  // 2 reactors per lobe
  const sectorConfigs = [
    { id: 'west_high', name: 'West Crystal Shelf', pos: new THREE.Vector3(-156, 24, -36) },
    { id: 'west_low', name: 'West Coolant Pit', pos: new THREE.Vector3(-140, -24, 42) },
    { id: 'east_high', name: 'East Ore Vault', pos: new THREE.Vector3(156, 22, 38) },
    { id: 'east_low', name: 'East Crusher Pit', pos: new THREE.Vector3(142, -26, -40) },
  ];

  const sectors: SectorInfo[] = [];
  const turretSpawns: Array<{ pos: THREE.Vector3; normal: THREE.Vector3 }> = [];
  const droneSpawns: THREE.Vector3[] = [];
  const pickupSpawns: Array<{ pos: THREE.Vector3; kind: 'shield' | 'energy' | 'missile' }> = [];

  for (let sIdx = 0; sIdx < sectorConfigs.length; sIdx++) {
    const cfg = sectorConfigs[sIdx];
    const reactor = buildReactorPylon(mats);
    reactor.group.position.copy(cfg.pos);
    group.add(reactor.group);
    sectors.push({ id: cfg.id, name: cfg.name, position: cfg.pos.clone(), reactor });

    const lobeCenter = new THREE.Vector3(cfg.pos.x < 0 ? -lobeOffset : lobeOffset, 0, 0);
    const supportGeo = new THREE.CylinderGeometry(3.5, 5.4, 58, 8);
    disposables.push(supportGeo);
    const support = new THREE.Mesh(supportGeo, mats.hullDark);
    support.position.set(cfg.pos.x, cfg.pos.y - 38, cfg.pos.z);
    group.add(support);

    addGuideRun(lobeCenter, cfg.pos, 2, mats, group, guideRings, 0.35, 0.72, 12.5);

    const dCount = 3 + Math.min(2, Math.floor((sectorSeed - 1) / 2));
    for (let d = 0; d < dCount; d++) {
      const a = (d * Math.PI * 2) / dCount + rng() * 0.6;
      droneSpawns.push(
        new THREE.Vector3(
          cfg.pos.x + Math.cos(a) * 20,
          cfg.pos.y + (rng() - 0.5) * 18,
          cfg.pos.z + Math.sin(a) * 20,
        ),
      );
    }

    const toCenter = lobeCenter.clone().sub(cfg.pos).normalize();
    for (const side of [-1, 1]) {
      const perp = new THREE.Vector3(-toCenter.z * side, 0, toCenter.x * side);
      const tPos = cfg.pos.clone().addScaledVector(perp, 20).add(new THREE.Vector3(0, side * 9, 0));
      turretSpawns.push({ pos: tPos, normal: toCenter });
    }

    pickupSpawns.push({
      pos: lobeCenter.clone().lerp(cfg.pos, 0.5).add(new THREE.Vector3(0, -4, 0)),
      kind: sIdx % 2 === 0 ? 'shield' : 'energy',
    });
  }

  // Tunnel resupply & patrols in each lobe center
  pickupSpawns.push({ pos: new THREE.Vector3(-18, -8, 0), kind: 'missile' });
  pickupSpawns.push({ pos: new THREE.Vector3(18, -8, 0), kind: 'missile' });
  droneSpawns.push(new THREE.Vector3(-lobeOffset + 12, 8, -28));
  droneSpawns.push(new THREE.Vector3(lobeOffset - 12, -8, 28));

  // Crystals heavily lining West Lobe; iron ore pillars inside East Lobe
  const crystalGeo = new THREE.ConeGeometry(1.3, 8.2, 5);
  disposables.push(crystalGeo);
  const crystalInst = new THREE.InstancedMesh(crystalGeo, mats.crystal, 44);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 44; i++) {
    const a = rng() * Math.PI * 2;
    const rad = 42 + rng() * 44;
    dummy.position.set(-lobeOffset + Math.cos(a) * rad, (rng() - 0.5) * 90, Math.sin(a) * rad);
    dummy.rotation.set((rng() - 0.5) * 1.3, rng() * Math.PI * 2, (rng() - 0.5) * 1.3);
    const cs = 0.9 + rng() * 1.9;
    dummy.scale.set(cs, cs * 1.3, cs);
    dummy.updateMatrix();
    crystalInst.setMatrixAt(i, dummy.matrix);
    crystalInst.setColorAt(i, new THREE.Color().setHSL(0.52 + (rng() - 0.5) * 0.06, 0.88, 0.62));
  }
  crystalInst.instanceMatrix.needsUpdate = true;
  if (crystalInst.instanceColor) crystalInst.instanceColor.needsUpdate = true;
  group.add(crystalInst);

  // Two industrial ore crusher struts in East Lobe
  const strutGeo = new THREE.CylinderGeometry(4.5, 6.0, 148, 8);
  disposables.push(strutGeo);
  for (const ez of [-36, 36]) {
    const strut = new THREE.Mesh(strutGeo, mats.hullDark);
    strut.position.set(lobeOffset + 4, 0, ez);
    group.add(strut);
    for (let y = -58; y <= 58; y += 14) {
      colliders.push({ center: new THREE.Vector3(lobeOffset + 4, y, ez), radius: 5.5 });
    }
  }

  // Dust motes spread across both lobes and tunnel
  const dust = createDust(
    rng,
    850,
    0xcbe6ff,
    tex.glowSprite,
    0.72,
    0.5,
    (i, out) => {
      if (i % 9 === 0) {
        out.x = (rng() - 0.5) * (tunnelHalfLen * 2);
        out.y = (rng() - 0.5) * 32;
        out.z = (rng() - 0.5) * 32;
      } else {
        const sign = i % 2 === 0 ? -1 : 1;
        const a = rng() * Math.PI * 2;
        const rad = Math.sqrt(rng()) * 82;
        out.x = sign * lobeOffset + Math.cos(a) * rad * 0.9;
        out.y = (rng() - 0.5) * 116;
        out.z = Math.sin(a) * rad;
      }
    },
    disposables,
  );
  group.add(dust.points);

  // Reusable temp vectors for union containment of West Lobe + East Lobe + Bore Tunnel
  const tmpCand = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const tmpNorm = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  const clampEllipsoid = (
    pos: THREE.Vector3,
    cx: number,
    rx: number,
    ry: number,
    rz: number,
    outPt: THREE.Vector3,
    outN: THREE.Vector3,
  ): boolean => {
    const ex = (pos.x - cx) / rx;
    const ey = pos.y / ry;
    const ez = pos.z / rz;
    const len = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (len <= 1) return true;
    outPt.set(cx + (ex / len) * rx, (ey / len) * ry, (ez / len) * rz);
    outN.set(-ex / rx, -ey / ry, -ez / rz).normalize();
    return false;
  };

  return {
    group,
    layoutId: 'twin_lobes',
    sectorName,
    domeRadiusXZ: 230,
    domeRadiusY: 96,
    colliders,
    boxColliders,
    sectors,
    gate,
    guideRings,
    dustPoints: dust.points,
    dustBasePos: dust.basePos,
    turretSpawns,
    droneSpawns,
    pickupSpawns,
    playerSpawnPos: new THREE.Vector3(-82, 4, 0),
    playerSpawnYaw: -Math.PI / 2, // looking +X right down the bore tunnel through the gate!
    theme: {
      background: 0x0a111a,
      fogColor: 0x0c141f,
      fogDensity: 0.0040,
      hemiSky: 0x7aa6cc,
      hemiGround: 0x3b2a1d,
      hemiIntensity: 0.94,
      keyColor: 0xffe0b5,
      keyIntensity: 1.35,
      rimColor: 0x3d89c9,
      rimIntensity: 0.65,
    },
    constrainPoint: (pos, radius, outNormal) => {
      const rx = lobeRx - 8 - radius;
      const ry = lobeRy - 8 - radius;
      const rz = lobeRz - 8 - radius;
      if (clampEllipsoid(pos, -lobeOffset, rx, ry, rz, tmpCand[0], tmpNorm[0])) return false;
      if (clampEllipsoid(pos, lobeOffset, rx, ry, rz, tmpCand[1], tmpNorm[1])) return false;

      // Central bore tunnel cylinder along X
      const tR = tunnelRadius - radius;
      const cx = THREE.MathUtils.clamp(pos.x, -tunnelHalfLen - 16, tunnelHalfLen + 16);
      const ryz = Math.hypot(pos.y, pos.z);
      if (Math.abs(pos.x) <= tunnelHalfLen + 16 && ryz <= tR) return false;
      const scaleYZ = ryz > tR && ryz > 0.001 ? tR / ryz : 1;
      tmpCand[2].set(cx, pos.y * scaleYZ, pos.z * scaleYZ);
      tmpNorm[2].set(cx - pos.x, -pos.y * (1 - scaleYZ), -pos.z * (1 - scaleYZ));
      if (tmpNorm[2].lengthSq() < 0.0001) tmpNorm[2].set(0, 1, 0);
      tmpNorm[2].normalize();

      // Pick nearest valid boundary
      let best = 0;
      let bestDistSq = pos.distanceToSquared(tmpCand[0]);
      for (let k = 1; k < 3; k++) {
        const dSq = pos.distanceToSquared(tmpCand[k]);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = k;
        }
      }
      pos.copy(tmpCand[best]);
      outNormal.copy(tmpNorm[best]);
      return true;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

// =============================================================================
// SECTOR 4: DRIFT MAZE (Easy open mining corridor grid with lit guides)
// =============================================================================
function buildDriftMaze(
  tex: ProceduralTextureSet,
  mats: SharedMaterials,
  sectorSeed: number,
  sectorName: string,
): BuiltWorld {
  const group = new THREE.Group();
  const rng = makeRng(9053 + sectorSeed * 71);
  const colliders: SphereCollider[] = [];
  const boxColliders: BoxCollider[] = [];
  const guideRings: THREE.Group[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const cellSize = 52; // wide generous corridors!
  const halfSpan = cellSize * 2.5; // 130m -> total 260x260
  const floorY = -24;
  const ceilY = 28;
  const height = ceilY - floorY;
  const centerY = (floorY + ceilY) * 0.5;

  // 5x5 easy navigable mining maze (every corner reachable with 2+ loop routes)
  // '#' solid rock pillar block, 'G' extraction gate, 'R' reactor vault, 'S' player spawn
  const grid = [
    'R..#R',
    '.#...',
    '.#G#.',
    '..S..',
    'R#..R',
  ];

  // Outer bedrock floor, ceiling, and perimeter walls
  const shellWallMat = new THREE.MeshStandardMaterial({
    color: 0x3b4554,
    map: tex.rockMap,
    normalMap: tex.rockNormal,
    roughness: 0.9,
    metalness: 0.14,
  });
  const blockMat = new THREE.MeshStandardMaterial({
    color: 0x434f61,
    map: tex.rockMap,
    normalMap: tex.rockNormal,
    roughness: 0.88,
    metalness: 0.16,
  });
  disposables.push(shellWallMat, blockMat);

  const floorGeo = new THREE.PlaneGeometry(halfSpan * 2 + 10, halfSpan * 2 + 10);
  disposables.push(floorGeo);
  const floorMesh = new THREE.Mesh(floorGeo, shellWallMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = floorY;
  group.add(floorMesh);

  const ceilMesh = new THREE.Mesh(floorGeo, shellWallMat);
  ceilMesh.rotation.x = Math.PI / 2;
  ceilMesh.position.y = ceilY;
  group.add(ceilMesh);

  const perimWallGeoX = new THREE.BoxGeometry(halfSpan * 2 + 12, height + 8, 6);
  const perimWallGeoZ = new THREE.BoxGeometry(6, height + 8, halfSpan * 2 + 12);
  disposables.push(perimWallGeoX, perimWallGeoZ);

  const nWall = new THREE.Mesh(perimWallGeoX, shellWallMat);
  nWall.position.set(0, centerY, -halfSpan - 3);
  const sWall = new THREE.Mesh(perimWallGeoX, shellWallMat);
  sWall.position.set(0, centerY, halfSpan + 3);
  const wWall = new THREE.Mesh(perimWallGeoZ, shellWallMat);
  wWall.position.set(-halfSpan - 3, centerY, 0);
  const eWall = new THREE.Mesh(perimWallGeoZ, shellWallMat);
  eWall.position.set(halfSpan + 3, centerY, 0);
  group.add(nWall, sWall, wWall, eWall);

  // Subtle floor grid lane strips so players can read turns instantly
  const laneGeo = new THREE.BoxGeometry(1.6, 0.3, cellSize * 0.86);
  const laneGeoX = new THREE.BoxGeometry(cellSize * 0.86, 0.3, 1.6);
  disposables.push(laneGeo, laneGeoX);

  const blockGeo = new THREE.BoxGeometry(cellSize - 2, height + 2, cellSize - 2);
  const trimGeo = new THREE.BoxGeometry(cellSize - 0.6, 3.2, cellSize - 0.6);
  const ceilingStripGeo = new THREE.BoxGeometry(cellSize * 0.55, 0.6, 2.2);
  disposables.push(blockGeo, trimGeo, ceilingStripGeo);

  const sectorConfigs: Array<{ id: string; name: string; pos: THREE.Vector3 }> = [];
  const sectors: SectorInfo[] = [];
  const turretSpawns: Array<{ pos: THREE.Vector3; normal: THREE.Vector3 }> = [];
  const droneSpawns: THREE.Vector3[] = [];
  const pickupSpawns: Array<{ pos: THREE.Vector3; kind: 'shield' | 'energy' | 'missile' }> = [];

  const reactorNames = ['NW Drift Vault', 'NE Drift Vault', 'SW Drift Vault', 'SE Drift Vault'];
  let rIdx = 0;

  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const ch = grid[row][col];
      const cx = (col - 2) * cellSize;
      const cz = (row - 2) * cellSize;

      if (ch === '#') {
        const pillar = new THREE.Mesh(blockGeo, blockMat);
        pillar.position.set(cx, centerY, cz);
        group.add(pillar);

        // Industrial hazard bumper at mid-height & steel cap bands
        const midTrim = new THREE.Mesh(trimGeo, mats.hazard);
        midTrim.position.set(cx, floorY + 8, cz);
        const topTrim = new THREE.Mesh(trimGeo, mats.hullSteel);
        topTrim.position.set(cx, ceilY - 6, cz);
        group.add(midTrim, topTrim);

        // Crisp AABB box collider for smooth flat wall-sliding!
        const h = (cellSize - 2) * 0.5;
        boxColliders.push({
          min: new THREE.Vector3(cx - h, floorY - 4, cz - h),
          max: new THREE.Vector3(cx + h, ceilY + 4, cz + h),
        });
      } else {
        // Illuminated floor & ceiling guide light inside every open drift cell
        const ceilLamp = new THREE.Mesh(ceilingStripGeo, ch === 'R' ? mats.amberGlow : mats.cyanGlow);
        ceilLamp.position.set(cx, ceilY - 0.5, cz);
        group.add(ceilLamp);

        if (ch === '.') {
          // Guide floor markers on open corridors
          if (row === 2 || row === 0 || row === 3 || row === 4) {
            const strip = new THREE.Mesh(laneGeoX, mats.cyanGlow);
            strip.position.set(cx, floorY + 0.25, cz);
            group.add(strip);
          }
          if (col === 0 || col === 2 || col === 4) {
            const strip = new THREE.Mesh(laneGeo, mats.cyanGlow);
            strip.position.set(cx, floorY + 0.25, cz);
            group.add(strip);
          }
        }

        if (ch === 'R') {
          const rPos = new THREE.Vector3(cx, centerY, cz);
          const reactor = buildReactorPylon(mats);
          reactor.group.position.copy(rPos);
          group.add(reactor.group);

          const baseH = Math.max(4, rPos.y - floorY - 8);
          const baseGeo = new THREE.CylinderGeometry(3.8, 5.6, baseH, 8);
          disposables.push(baseGeo);
          const base = new THREE.Mesh(baseGeo, mats.hullDark);
          base.position.set(cx, floorY + baseH / 2, cz);
          group.add(base);

          const rName = reactorNames[rIdx % reactorNames.length];
          sectors.push({ id: `maze_${rIdx}`, name: rName, position: rPos.clone(), reactor });
          sectorConfigs.push({ id: `maze_${rIdx}`, name: rName, pos: rPos });

          const light = new THREE.PointLight(0xffa042, 95, 90, 1.3);
          light.position.set(cx, centerY + 14, cz);
          group.add(light);

          // Place an amber guide ring along the open north/south corridor into each corner vault
          const openDirZ = row === 0 ? 1 : -1;
          const openDirX = col === 0 ? 1 : -1;
          const ring = buildGuideRing(11.5, mats, mats.amberGlow);
          ring.position.set(cx, centerY, cz + openDirZ * (cellSize * 0.48));
          ring.lookAt(rPos);
          group.add(ring);
          guideRings.push(ring);

          // 2 drones per vault + 1 turret flanking open approach
          const dCount = 2 + Math.min(2, Math.floor((sectorSeed - 1) / 2));
          for (let d = 0; d < dCount; d++) {
            droneSpawns.push(
              new THREE.Vector3(
                cx + (rng() - 0.5) * 18,
                centerY + (rng() - 0.5) * 16,
                cz + (rng() - 0.5) * 18,
              ),
            );
          }
          turretSpawns.push({
            pos: new THREE.Vector3(cx + openDirX * 14, centerY + 10, cz + openDirZ * 14),
            normal: new THREE.Vector3(0, 0, -openDirZ),
          });
          pickupSpawns.push({
            pos: new THREE.Vector3(cx, floorY + 7, cz + openDirZ * 18),
            kind: rIdx % 2 === 0 ? 'shield' : 'missile',
          });
          rIdx++;
        }
      }
    }
  }

  // Extra patrolling drones in the outer corridors
  droneSpawns.push(new THREE.Vector3(-cellSize * 2, centerY, 0));
  droneSpawns.push(new THREE.Vector3(cellSize * 2, centerY, 0));
  droneSpawns.push(new THREE.Vector3(0, centerY, -cellSize));
  pickupSpawns.push({ pos: new THREE.Vector3(0, floorY + 8, cellSize), kind: 'energy' });
  pickupSpawns.push({ pos: new THREE.Vector3(-cellSize, floorY + 8, -cellSize * 2), kind: 'shield' });
  pickupSpawns.push({ pos: new THREE.Vector3(cellSize, floorY + 8, cellSize), kind: 'missile' });

  const gate = buildExtractionGate(mats);
  gate.group.position.set(0, centerY, 0);
  group.add(gate.group);

  // Subtle floating dust in the corridors
  const dust = createDust(
    rng,
    600,
    0x93d5ff,
    tex.glowSprite,
    0.65,
    0.42,
    (_i, out) => {
      out.x = (rng() - 0.5) * halfSpan * 1.9;
      out.y = floorY + 2 + rng() * (height - 4);
      out.z = (rng() - 0.5) * halfSpan * 1.9;
    },
    disposables,
  );
  group.add(dust.points);

  return {
    group,
    layoutId: 'maze',
    sectorName,
    domeRadiusXZ: halfSpan + 10,
    domeRadiusY: 42,
    colliders,
    boxColliders,
    sectors,
    gate,
    guideRings,
    dustPoints: dust.points,
    dustBasePos: dust.basePos,
    turretSpawns,
    droneSpawns,
    pickupSpawns,
    playerSpawnPos: new THREE.Vector3(0, centerY, cellSize),
    playerSpawnYaw: 0, // looking straight North toward the central hub Gate
    theme: {
      background: 0x0c131c,
      fogColor: 0x0f1824,
      fogDensity: 0.0054,
      hemiSky: 0x8bb6e0,
      hemiGround: 0x3b3124,
      hemiIntensity: 1.05,
      keyColor: 0xe6f0ff,
      keyIntensity: 1.35,
      rimColor: 0xf59e0b,
      rimIntensity: 0.48,
    },
    constrainPoint: (pos, radius, outNormal) => {
      let hit = false;
      const limit = halfSpan - radius;
      outNormal.set(0, 0, 0);
      if (pos.x > limit) {
        pos.x = limit;
        outNormal.x -= 1;
        hit = true;
      } else if (pos.x < -limit) {
        pos.x = -limit;
        outNormal.x += 1;
        hit = true;
      }
      if (pos.z > limit) {
        pos.z = limit;
        outNormal.z -= 1;
        hit = true;
      } else if (pos.z < -limit) {
        pos.z = -limit;
        outNormal.z += 1;
        hit = true;
      }
      if (pos.y > ceilY - radius) {
        pos.y = ceilY - radius;
        outNormal.y -= 1;
        hit = true;
      } else if (pos.y < floorY + radius) {
        pos.y = floorY + radius;
        outNormal.y += 1;
        hit = true;
      }
      if (hit) outNormal.normalize();
      return hit;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

// =============================================================================
// SECTOR 5: MAGMA SMELTER (Volcanic foundry dome over glowing lava & gantries)
// =============================================================================
function buildMagmaSmelter(
  tex: ProceduralTextureSet,
  mats: SharedMaterials,
  sectorSeed: number,
  sectorName: string,
): BuiltWorld {
  const group = new THREE.Group();
  const rng = makeRng(3119 + sectorSeed * 157);
  const colliders: SphereCollider[] = [];
  const boxColliders: BoxCollider[] = [];
  const guideRings: THREE.Group[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const domeRadiusXZ = 240;
  const domeRadiusY = 104;

  const obsidianMat = cloneRockMaterial(tex, 15, 10, disposables, 0.88, 0.14);
  const domeGeo = new THREE.SphereGeometry(1, 52, 34);
  const posAttr = domeGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const nx = posAttr.getX(i);
    const ny = posAttr.getY(i);
    const nz = posAttr.getZ(i);
    let x = nx * domeRadiusXZ;
    let y = ny * domeRadiusY;
    let z = nz * domeRadiusXZ;
    const n = rockNoise(x * 1.1, y, z * 1.1);
    const disp = 1.0 + n * 0.085;
    x *= disp;
    y *= disp;
    z *= disp;
    posAttr.setXYZ(i, x, y, z);

    // Charcoal obsidian overhead grading into fiery reflected amber near lava line
    const lowHeat = THREE.MathUtils.clamp((0.05 - ny) * 1.8, 0, 1);
    tmpColor.setRGB(
      0.28 + lowHeat * 0.62 + n * 0.05,
      0.22 + lowHeat * 0.22 + n * 0.03,
      0.22 + lowHeat * 0.04,
    );
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  domeGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  domeGeo.computeVertexNormals();
  disposables.push(domeGeo);
  group.add(new THREE.Mesh(domeGeo, obsidianMat));

  // Glowing animated magma basin floor far below
  const magmaTex = createMagmaTexture(512 + sectorSeed);
  const magmaMat = new THREE.MeshBasicMaterial({ map: magmaTex, color: 0xffd1a8 });
  const magmaGeo = new THREE.CircleGeometry(246, 40);
  disposables.push(magmaTex, magmaMat, magmaGeo);
  const magmaMesh = new THREE.Mesh(magmaGeo, magmaMat);
  magmaMesh.rotation.x = -Math.PI / 2;
  magmaMesh.position.y = -72;
  group.add(magmaMesh);

  const lavaGlow = new THREE.PointLight(0xff5a1a, 240, 320, 1.0);
  lavaGlow.position.set(0, -52, 0);
  group.add(lavaGlow);

  // Suspended industrial foundry gantry bridges crisscrossing the caldera
  const bridgeGeo = new THREE.BoxGeometry(280, 3.2, 10);
  const railGeo = new THREE.BoxGeometry(280, 1.1, 0.9);
  disposables.push(bridgeGeo, railGeo);
  for (let b = 0; b < 2; b++) {
    const bGroup = new THREE.Group();
    bGroup.position.y = b === 0 ? -36 : 38;
    bGroup.rotation.y = b === 0 ? Math.PI / 4 : -Math.PI / 4;
    bGroup.add(new THREE.Mesh(bridgeGeo, mats.hullDark));
    const railL = new THREE.Mesh(railGeo, mats.hazard);
    railL.position.set(0, 2.2, -4.6);
    const railR = new THREE.Mesh(railGeo, mats.hazard);
    railR.position.set(0, 2.2, 4.6);
    bGroup.add(railL, railR);
    group.add(bGroup);
  }

  // Dark basalt volcanic spires rising straight out of the lava
  const spireGeo = new THREE.ConeGeometry(12, 148, 7);
  const spireMat = new THREE.MeshStandardMaterial({
    color: 0x261a17,
    map: tex.rockMap,
    normalMap: tex.rockNormal,
    roughness: 0.92,
  });
  disposables.push(spireGeo, spireMat);
  const spireCoords: Array<[number, number]> = [
    [-78, -76],
    [82, -74],
    [-80, 78],
    [78, 82],
  ];
  for (const [sx, sz] of spireCoords) {
    const spire = new THREE.Mesh(spireGeo, spireMat);
    spire.position.set(sx, -8, sz);
    group.add(spire);
    for (let y = -58; y <= 46; y += 14) {
      const t = THREE.MathUtils.clamp((66 - y) / 148, 0.15, 1);
      colliders.push({ center: new THREE.Vector3(sx, y, sz), radius: 10.5 * t });
    }
  }

  const gate = buildExtractionGate(mats);
  gate.group.position.set(0, 0, 0);
  group.add(gate.group);

  const sectorConfigs = [
    { id: 'north_smelter', name: 'North Smelter', pos: new THREE.Vector3(0, 14, -142) },
    { id: 'east_crucible', name: 'East Crucible', pos: new THREE.Vector3(144, -8, 0) },
    { id: 'south_foundry', name: 'South Foundry', pos: new THREE.Vector3(0, 22, 142) },
    { id: 'west_slag', name: 'West Slag Pit', pos: new THREE.Vector3(-144, -18, 0) },
  ];

  const sectors: SectorInfo[] = [];
  const turretSpawns: Array<{ pos: THREE.Vector3; normal: THREE.Vector3 }> = [];
  const droneSpawns: THREE.Vector3[] = [];
  const pickupSpawns: Array<{ pos: THREE.Vector3; kind: 'shield' | 'energy' | 'missile' }> = [];
  const origin = new THREE.Vector3(0, 0, 0);

  for (let sIdx = 0; sIdx < sectorConfigs.length; sIdx++) {
    const cfg = sectorConfigs[sIdx];
    const reactor = buildReactorPylon(mats);
    reactor.group.position.copy(cfg.pos);
    group.add(reactor.group);
    sectors.push({ id: cfg.id, name: cfg.name, position: cfg.pos.clone(), reactor });

    const islandGeo = new THREE.CylinderGeometry(18, 11, 90, 8);
    disposables.push(islandGeo);
    const island = new THREE.Mesh(islandGeo, spireMat);
    island.position.set(cfg.pos.x, cfg.pos.y - 54, cfg.pos.z);
    group.add(island);

    addGuideRun(origin, cfg.pos, 3, mats, group, guideRings, 0.36, 0.78, 13.5);

    const dCount = 3 + Math.min(2, Math.floor((sectorSeed - 1) / 2));
    for (let d = 0; d < dCount; d++) {
      const a = (d * Math.PI * 2) / dCount + rng() * 0.6;
      droneSpawns.push(
        new THREE.Vector3(
          cfg.pos.x + Math.cos(a) * 26,
          cfg.pos.y + (rng() - 0.5) * 22,
          cfg.pos.z + Math.sin(a) * 26,
        ),
      );
    }

    const dir = cfg.pos.clone().normalize();
    for (const side of [-1, 1]) {
      const perp = new THREE.Vector3(-dir.z * side, 0, dir.x * side);
      const tPos = cfg.pos.clone().addScaledVector(perp, 24).addScaledVector(dir, -12);
      tPos.y += side * 11;
      turretSpawns.push({ pos: tPos, normal: dir.clone().negate() });
    }

    pickupSpawns.push({
      pos: cfg.pos.clone().multiplyScalar(0.55).add(new THREE.Vector3(0, -3, 0)),
      kind: sIdx % 2 === 0 ? 'shield' : 'energy',
    });
    pickupSpawns.push({
      pos: cfg.pos.clone().addScaledVector(dir, 22).add(new THREE.Vector3(0, 6, 0)),
      kind: 'missile',
    });
  }

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + 0.4;
    droneSpawns.push(new THREE.Vector3(Math.cos(a) * 66, (rng() - 0.5) * 26, Math.sin(a) * 66));
  }

  // Rising glowing volcanic embers
  const dust = createDust(
    rng,
    920,
    0xff9438,
    tex.glowSprite,
    0.85,
    0.65,
    (_i, out) => {
      const a = rng() * Math.PI * 2;
      const rad = Math.sqrt(rng()) * 208;
      out.x = Math.cos(a) * rad;
      out.y = -68 + rng() * 145;
      out.z = Math.sin(a) * rad;
    },
    disposables,
  );
  group.add(dust.points);

  const rxBound = domeRadiusXZ * 0.9;
  const ryBound = domeRadiusY * 0.78;

  return {
    group,
    layoutId: 'smelter',
    sectorName,
    domeRadiusXZ,
    domeRadiusY,
    colliders,
    boxColliders,
    sectors,
    gate,
    guideRings,
    dustPoints: dust.points,
    dustBasePos: dust.basePos,
    turretSpawns,
    droneSpawns,
    pickupSpawns,
    playerSpawnPos: new THREE.Vector3(0, 12, 68),
    playerSpawnYaw: 0,
    theme: {
      background: 0x180a06,
      fogColor: 0x220e07,
      fogDensity: 0.0042,
      hemiSky: 0xffa66e,
      hemiGround: 0x7a1c08,
      hemiIntensity: 1.05,
      keyColor: 0xffd5ad,
      keyIntensity: 1.45,
      rimColor: 0xff5a1f,
      rimIntensity: 0.95,
    },
    constrainPoint: (pos, radius, outNormal) => {
      let hit = false;
      const rx = rxBound - radius;
      const ry = ryBound - radius;
      const ex = pos.x / rx;
      const ey = pos.y / ry;
      const ez = pos.z / rx;
      const ellipLen = Math.sqrt(ex * ex + ey * ey + ez * ez);
      outNormal.set(0, 0, 0);
      if (ellipLen > 1) {
        pos.set((ex / ellipLen) * rx, (ey / ellipLen) * ry, (ez / ellipLen) * rx);
        outNormal.set(-ex / rx, -ey / ry, -ez / rx).normalize();
        hit = true;
      }
      // Keep ship safely above the molten magma pool
      const minFloorY = -62 + radius;
      if (pos.y < minFloorY) {
        pos.y = minFloorY;
        outNormal.set(0, 1, 0);
        hit = true;
      }
      return hit;
    },
    update: (_simTime, dt) => {
      magmaTex.offset.x = (magmaTex.offset.x + dt * 0.018) % 1;
      magmaTex.offset.y = (magmaTex.offset.y + dt * 0.012) % 1;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
