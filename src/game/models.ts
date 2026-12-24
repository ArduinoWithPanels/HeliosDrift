import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import { EnemyKind, PickupKind } from './types';

export interface SharedMaterials {
  hullDark: THREE.MeshStandardMaterial;
  hullSteel: THREE.MeshStandardMaterial;
  hazard: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  matteCarbon: THREE.MeshStandardMaterial;
  amberGlow: THREE.MeshStandardMaterial;
  cyanGlow: THREE.MeshStandardMaterial;
  crimsonGlow: THREE.MeshStandardMaterial;
  emeraldGlow: THREE.MeshStandardMaterial;
  reactorCore: THREE.MeshStandardMaterial;
  crystal: THREE.MeshPhysicalMaterial;
  dispose: () => void;
}

export function createSharedMaterials(
  tex: ProceduralTextureSet,
): SharedMaterials {
  const hullDark = new THREE.MeshStandardMaterial({
    color: 0x3b4654,
    map: tex.metalMap,
    normalMap: tex.metalNormal,
    roughnessMap: tex.metalRoughness,
    metalness: 0.72,
    roughness: 0.55,
  });

  const hullSteel = new THREE.MeshStandardMaterial({
    color: 0x7e8c9e,
    map: tex.metalMap,
    normalMap: tex.metalNormal,
    metalness: 0.85,
    roughness: 0.28,
  });

  const hazard = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.hazardMap,
    metalness: 0.25,
    roughness: 0.62,
  });

  const chrome = new THREE.MeshStandardMaterial({
    color: 0xd0d8e2,
    metalness: 0.96,
    roughness: 0.16,
  });

  const matteCarbon = new THREE.MeshStandardMaterial({
    color: 0x1a2029,
    metalness: 0.18,
    roughness: 0.82,
  });

  const amberGlow = new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: 0xff8800,
    emissiveIntensity: 2.2,
    roughness: 0.25,
    metalness: 0.1,
  });

  const cyanGlow = new THREE.MeshStandardMaterial({
    color: 0x67e8f9,
    emissive: 0x06b6d4,
    emissiveIntensity: 2.2,
    roughness: 0.22,
    metalness: 0.1,
  });

  const crimsonGlow = new THREE.MeshStandardMaterial({
    color: 0xf87171,
    emissive: 0xef233c,
    emissiveIntensity: 2.4,
    roughness: 0.2,
    metalness: 0.1,
  });

  const emeraldGlow = new THREE.MeshStandardMaterial({
    color: 0x6ee7b7,
    emissive: 0x10b981,
    emissiveIntensity: 2.2,
    roughness: 0.22,
    metalness: 0.1,
  });

  const reactorCore = new THREE.MeshStandardMaterial({
    color: 0xffd088,
    map: tex.reactorMap,
    emissive: 0xff6b00,
    emissiveMap: tex.reactorEmissive,
    emissiveIntensity: 2.6,
    roughness: 0.25,
    metalness: 0.35,
  });

  const crystal = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: 0x0369a1,
    emissiveIntensity: 0.75,
    roughness: 0.12,
    metalness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  return {
    hullDark,
    hullSteel,
    hazard,
    chrome,
    matteCarbon,
    amberGlow,
    cyanGlow,
    crimsonGlow,
    emeraldGlow,
    reactorCore,
    crystal,
    dispose: () => {
      hullDark.dispose();
      hullSteel.dispose();
      hazard.dispose();
      chrome.dispose();
      matteCarbon.dispose();
      amberGlow.dispose();
      cyanGlow.dispose();
      crimsonGlow.dispose();
      emeraldGlow.dispose();
      reactorCore.dispose();
      crystal.dispose();
    },
  };
}

// First-person cockpit twin cannons & subtle canopy framing (attached to camera)
export interface CockpitRig {
  group: THREE.Group;
  leftBarrel: THREE.Group;
  rightBarrel: THREE.Group;
  leftMuzzle: THREE.Mesh;
  rightMuzzle: THREE.Mesh;
  muzzleLight: THREE.PointLight;
  cannonGlowMat: THREE.MeshStandardMaterial;
}

export function buildCockpitRig(mats: SharedMaterials): CockpitRig {
  const group = new THREE.Group();

  const cannonGlowMat = new THREE.MeshStandardMaterial({
    color: 0x67e8f9,
    emissive: 0x22d3ee,
    emissiveIntensity: 1.8,
    roughness: 0.2,
    metalness: 0.2,
  });

  const buildCannon = (side: -1 | 1): { barrel: THREE.Group; muzzle: THREE.Mesh } => {
    const barrel = new THREE.Group();
    barrel.position.set(side * 0.76, -0.44, -0.82);

    // Primary beveled housing
    const housingGeo = new THREE.BoxGeometry(0.18, 0.16, 0.72);
    const housing = new THREE.Mesh(housingGeo, mats.hullDark);
    housing.position.set(0, 0, 0.12);
    barrel.add(housing);

    // Side armored cheek fairing
    const cheekGeo = new THREE.BoxGeometry(0.06, 0.12, 0.56);
    const cheek = new THREE.Mesh(cheekGeo, mats.hullSteel);
    cheek.position.set(side * 0.11, -0.02, 0.14);
    cheek.rotation.z = side * -0.18;
    barrel.add(cheek);

    // Cooling fins (3 staggered matte carbon rings)
    const finGeo = new THREE.BoxGeometry(0.21, 0.19, 0.045);
    for (let i = 0; i < 3; i++) {
      const fin = new THREE.Mesh(finGeo, mats.matteCarbon);
      fin.position.set(0, 0, -0.04 - i * 0.09);
      barrel.add(fin);
    }

    // Twin protruding barrels
    const tubeGeo = new THREE.CylinderGeometry(0.032, 0.038, 0.58, 10);
    tubeGeo.rotateX(Math.PI / 2);
    const upperTube = new THREE.Mesh(tubeGeo, mats.chrome);
    upperTube.position.set(side * -0.02, 0.03, -0.34);
    barrel.add(upperTube);

    const lowerTube = new THREE.Mesh(tubeGeo, mats.hullSteel);
    lowerTube.position.set(side * 0.03, -0.035, -0.28);
    lowerTube.scale.set(0.85, 0.85, 0.82);
    barrel.add(lowerTube);

    // Glowing plasma conduit strip along inner edge
    const conduitGeo = new THREE.BoxGeometry(0.025, 0.026, 0.62);
    const conduit = new THREE.Mesh(conduitGeo, cannonGlowMat);
    conduit.position.set(side * -0.088, 0.04, -0.06);
    barrel.add(conduit);

    // Muzzle flash emitter disc
    const muzzleGeo = new THREE.SphereGeometry(0.09, 10, 8);
    const muzzleMat = new THREE.MeshBasicMaterial({
      color: 0xa5f3fc,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const muzzle = new THREE.Mesh(muzzleGeo, muzzleMat);
    muzzle.position.set(side * -0.02, 0.03, -0.66);
    barrel.add(muzzle);

    // Angle cannons slightly inward toward reticle convergence
    barrel.rotation.y = side * 0.05;
    barrel.rotation.x = 0.02;

    return { barrel, muzzle };
  };

  const left = buildCannon(-1);
  const right = buildCannon(1);
  group.add(left.barrel, right.barrel);

  // Subtle corner canopy struts (frame periphery only — center viewport 100% open)
  const strutGeo = new THREE.BoxGeometry(0.045, 0.95, 0.045);
  const leftStrut = new THREE.Mesh(strutGeo, mats.matteCarbon);
  leftStrut.position.set(-1.38, 0.18, -1.05);
  leftStrut.rotation.z = -0.34;
  leftStrut.rotation.x = 0.18;
  group.add(leftStrut);

  const rightStrut = new THREE.Mesh(strutGeo, mats.matteCarbon);
  rightStrut.position.set(1.38, 0.18, -1.05);
  rightStrut.rotation.z = 0.34;
  rightStrut.rotation.x = 0.18;
  group.add(rightStrut);

  // Lower dashboard coaming lip
  const lipGeo = new THREE.BoxGeometry(1.75, 0.06, 0.25);
  const lip = new THREE.Mesh(lipGeo, mats.matteCarbon);
  lip.position.set(0, -0.72, -1.08);
  lip.rotation.x = 0.25;
  group.add(lip);

  const muzzleLight = new THREE.PointLight(0x38bdf8, 0, 14, 2);
  muzzleLight.position.set(0, -0.25, -1.6);
  group.add(muzzleLight);

  return {
    group,
    leftBarrel: left.barrel,
    rightBarrel: right.barrel,
    leftMuzzle: left.muzzle,
    rightMuzzle: right.muzzle,
    muzzleLight,
    cannonGlowMat,
  };
}

// Composite Sector Reactor Core Pylon (9+ distinct parts with animated rings)
export interface ReactorModel {
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  ringA: THREE.Mesh;
  ringB: THREE.Mesh;
  beaconLight: THREE.PointLight;
  beaconMat: THREE.MeshStandardMaterial;
  coreMat: THREE.MeshStandardMaterial;
}

export function buildReactorPylon(mats: SharedMaterials): ReactorModel {
  const group = new THREE.Group();

  // Base pedestal (lower octagonal flange)
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 9.4, 3.2, 8),
    mats.hullDark,
  );
  base.position.y = -7.8;
  group.add(base);

  // Hazard collar ring at base
  const hazardCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(6.6, 7.3, 1.3, 8),
    mats.hazard,
  );
  hazardCollar.position.y = -5.8;
  group.add(hazardCollar);

  // Upper cap pedestal
  const topCap = new THREE.Mesh(
    new THREE.CylinderGeometry(5.6, 7.0, 2.6, 8),
    mats.hullDark,
  );
  topCap.position.y = 7.6;
  group.add(topCap);

  // Top beacon mast
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.9, 6.2, 8),
    mats.hullSteel,
  );
  mast.position.y = 11.4;
  group.add(mast);

  const beaconMat = mats.amberGlow.clone();
  const beaconTip = new THREE.Mesh(new THREE.OctahedronGeometry(1.3, 1), beaconMat);
  beaconTip.position.y = 14.8;
  group.add(beaconTip);

  // 4 Structural curved/angled cage ribs
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const rib = new THREE.Group();
    rib.rotation.y = angle;

    const strut = new THREE.Mesh(
      new THREE.BoxGeometry(1.25, 13.8, 1.8),
      mats.hullSteel,
    );
    strut.position.set(6.4, 0, 0);
    rib.add(strut);

    const clampTop = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 1.4, 2.4),
      mats.matteCarbon,
    );
    clampTop.position.set(5.4, 6.4, 0);
    rib.add(clampTop);

    const clampBot = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 1.4, 2.4),
      mats.matteCarbon,
    );
    clampBot.position.set(5.4, -6.4, 0);
    rib.add(clampBot);

    group.add(rib);
  }

  // Unique core material per reactor so hit flashes don't tint other cores
  const coreMat = mats.reactorCore.clone();
  const coreMesh = new THREE.Mesh(
    new THREE.IcosahedronGeometry(3.8, 2),
    coreMat,
  );
  group.add(coreMesh);

  // Two counter-rotating containment gyro rings
  const ringA = new THREE.Mesh(
    new THREE.TorusGeometry(4.9, 0.36, 10, 28),
    mats.chrome,
  );
  group.add(ringA);

  const ringB = new THREE.Mesh(
    new THREE.TorusGeometry(5.6, 0.24, 10, 28),
    mats.amberGlow,
  );
  ringB.rotation.x = Math.PI / 2;
  group.add(ringB);

  const beaconLight = new THREE.PointLight(0xff8c1a, 80, 95, 1.5);
  beaconLight.position.set(0, 2, 0);
  group.add(beaconLight);

  return { group, coreMesh, ringA, ringB, beaconLight, beaconMat, coreMat };
}

// Enemy Composite Models
export interface EnemyModel {
  group: THREE.Group;
  rotor?: THREE.Object3D;
  bodyMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.MeshStandardMaterial;
}

export function buildEnemyModel(
  kind: EnemyKind,
  mats: SharedMaterials,
): EnemyModel {
  const group = new THREE.Group();
  const bodyMat =
    kind === EnemyKind.Driller ? mats.hullDark.clone() : mats.hullSteel.clone();
  const eyeMat =
    kind === EnemyKind.Stinger
      ? mats.crimsonGlow.clone()
      : kind === EnemyKind.Driller
        ? mats.amberGlow.clone()
        : mats.cyanGlow.clone();

  if (kind === EnemyKind.Stinger) {
    // Agile tri-wing interceptor orb
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.75, 1), bodyMat);
    core.scale.set(1, 0.85, 1.25);
    group.add(core);

    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.72, 12, 10), eyeMat);
    visor.position.set(0, 0.05, 1.6);
    visor.scale.set(1.2, 0.72, 0.7);
    group.add(visor);

    // 3 swept razor wings + wingtip twin blasters
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 + Math.PI / 2;
      const wingGroup = new THREE.Group();
      wingGroup.rotation.z = a;

      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 2.7, 1.65),
        mats.matteCarbon,
      );
      blade.position.set(0, 2.2, -0.25);
      blade.rotation.x = 0.2;
      wingGroup.add(blade);

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.45, 1.9),
        mats.hazard,
      );
      trim.position.set(0, 3.2, -0.1);
      wingGroup.add(trim);

      if (i > 0) {
        const pod = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.22, 1.8, 8),
          mats.chrome,
        );
        pod.rotation.x = Math.PI / 2;
        pod.position.set(0, 2.6, 0.85);
        wingGroup.add(pod);
      }

      group.add(wingGroup);
    }

    // Rear thruster ring
    const thruster = new THREE.Mesh(
      new THREE.TorusGeometry(0.82, 0.16, 8, 16),
      eyeMat,
    );
    thruster.position.set(0, 0, -2.1);
    group.add(thruster);

    return { group, bodyMat, eyeMat };
  }

  if (kind === EnemyKind.Driller) {
    // Heavy armored industrial mining gunship
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.6, 4.4), bodyMat);
    group.add(hull);

    // Sloped front hazard bumper shield
    const bumper = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 0.85, 1.2),
      mats.hazard,
    );
    bumper.position.set(0, -0.85, 2.2);
    bumper.rotation.x = 0.35;
    group.add(bumper);

    // Sensor eye slit
    const eye = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.55, 0.4), eyeMat);
    eye.position.set(0, 0.45, 2.15);
    group.add(eye);

    // Twin armored side gun nacelles
    for (const s of [-1, 1]) {
      const pod = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 1.45, 3.2),
        mats.hullSteel,
      );
      pod.position.set(s * 2.5, -0.1, 0.2);
      group.add(pod);

      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.32, 2.6, 8),
        mats.chrome,
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(s * 2.5, -0.1, 2.1);
      group.add(barrel);

      const vent = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.65, 0.5, 10),
        eyeMat,
      );
      vent.rotation.x = Math.PI / 2;
      vent.position.set(s * 1.15, 0.1, -2.35);
      group.add(vent);
    }

    // Rotating upper gyro shield ring
    const rotor = new THREE.Mesh(
      new THREE.TorusGeometry(2.7, 0.22, 8, 20),
      mats.matteCarbon,
    );
    rotor.rotation.x = Math.PI / 2;
    rotor.position.y = 1.65;
    group.add(rotor);

    return { group, rotor, bodyMat, eyeMat };
  }

  // Crystal Turret (anchored security gunpod)
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(1.9, 2.6, 2.2, 8),
    mats.matteCarbon,
  );
  base.position.y = -1.6;
  group.add(base);

  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(1.65, 1.9, 0.6, 8),
    mats.hazard,
  );
  collar.position.y = -0.3;
  group.add(collar);

  const head = new THREE.Mesh(new THREE.SphereGeometry(1.65, 12, 10), bodyMat);
  head.position.y = 0.8;
  group.add(head);

  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.65, 10, 8), eyeMat);
  lens.position.set(0, 0.9, 1.45);
  group.add(lens);

  for (const s of [-1, 1]) {
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.26, 2.8, 8),
      mats.chrome,
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(s * 1.35, 0.75, 1.3);
    group.add(barrel);
  }

  return { group, bodyMat, eyeMat };
}

// Monumental Central Extraction Gate (double counter-rotating portal)
export interface ExtractionGateModel {
  group: THREE.Group;
  outerRing: THREE.Group;
  innerRing: THREE.Group;
  fieldMesh: THREE.Mesh;
  fieldMat: THREE.ShaderMaterial;
  accentMat: THREE.MeshStandardMaterial;
  gateLight: THREE.PointLight;
}

export function buildExtractionGate(
  mats: SharedMaterials,
): ExtractionGateModel {
  const group = new THREE.Group();

  const accentMat = mats.amberGlow.clone();

  // Outer fixed gantry ring with 8 radial clamps
  const outerRing = new THREE.Group();
  const mainTorus = new THREE.Mesh(
    new THREE.TorusGeometry(22, 1.9, 12, 48),
    mats.hullDark,
  );
  outerRing.add(mainTorus);

  const innerTrim = new THREE.Mesh(
    new THREE.TorusGeometry(20.1, 0.42, 8, 48),
    accentMat,
  );
  outerRing.add(innerTrim);

  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const clamp = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 4.6, 4.2),
      i % 2 === 0 ? mats.hazard : mats.hullSteel,
    );
    clamp.position.set(Math.cos(a) * 22, Math.sin(a) * 22, 0);
    clamp.rotation.z = a + Math.PI / 2;
    outerRing.add(clamp);
  }
  group.add(outerRing);

  // Inner counter-rotating stabilizer ring
  const innerRing = new THREE.Group();
  const stabilizer = new THREE.Mesh(
    new THREE.TorusGeometry(17.5, 0.65, 10, 36),
    mats.chrome,
  );
  innerRing.add(stabilizer);

  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const fin = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 2.8, 1.5),
      accentMat,
    );
    fin.position.set(Math.cos(a) * 17.5, Math.sin(a) * 17.5, 0);
    fin.rotation.z = a + Math.PI / 2;
    innerRing.add(fin);
  }
  group.add(innerRing);

  // Portal energy field shader (shifts from dormant amber lattice to active swirling emerald-cyan vortex)
  const fieldMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpen: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpen;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float a = atan(p.y, p.x);
        float swirl = sin(a * 6.0 + r * 14.0 - uTime * 3.8) * 0.5 + 0.5;
        float rings = sin(r * 22.0 - uTime * 5.0) * 0.5 + 0.5;
        vec3 lockedCol = vec3(0.95, 0.45, 0.08);
        vec3 openCol = mix(vec3(0.06, 0.85, 0.92), vec3(0.22, 0.98, 0.62), swirl);
        vec3 col = mix(lockedCol, openCol, uOpen);
        float edge = smoothstep(0.55, 0.98, r);
        float core = (1.0 - r) * 0.35 + rings * 0.35 + edge * 0.65;
        float alpha = mix(0.08 + edge * 0.14, 0.32 + core * 0.42, uOpen);
        gl_FragColor = vec4(col * (1.0 + uOpen * 0.65), alpha);
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const fieldMesh = new THREE.Mesh(new THREE.CircleGeometry(17.1, 48), fieldMat);
  group.add(fieldMesh);

  const gateLight = new THREE.PointLight(0xf59e0b, 75, 110, 1.5);
  gateLight.position.set(0, 0, 0);
  group.add(gateLight);

  return { group, outerRing, innerRing, fieldMesh, fieldMat, accentMat, gateLight };
}

// Fly-through industrial octagonal guide ring
export function buildGuideRing(
  radius: number,
  mats: SharedMaterials,
  accentMat: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();
  const main = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 1.05, 8, 8),
    mats.hullDark,
  );
  main.rotation.z = Math.PI / 8;
  group.add(main);

  // Inner edge light strips (4 cardinal beacons)
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 0.6, 1.4),
      accentMat,
    );
    strip.position.set(Math.cos(a) * (radius - 0.95), Math.sin(a) * (radius - 0.95), 0);
    strip.rotation.z = a + Math.PI / 2;
    group.add(strip);
  }

  return group;
}

// Composite Pickup Canisters
export function buildPickupModel(
  kind: PickupKind,
  mats: SharedMaterials,
): THREE.Group {
  const group = new THREE.Group();
  const glowMat =
    kind === PickupKind.Shield
      ? mats.emeraldGlow
      : kind === PickupKind.Energy
        ? mats.cyanGlow
        : mats.amberGlow;

  if (kind === PickupKind.Shield) {
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), glowMat);
    group.add(core);
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(1.65, 0.12, 8, 20),
      mats.chrome,
    );
    group.add(halo);
  } else if (kind === PickupKind.Energy) {
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.0, 1), glowMat);
    group.add(core);
    const capTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.72, 0.45, 8),
      mats.hullSteel,
    );
    capTop.position.y = 1.05;
    group.add(capTop);
    const capBot = capTop.clone();
    capBot.position.y = -1.05;
    capBot.rotation.x = Math.PI;
    group.add(capBot);
  } else {
    // Homing Missile canister
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 2.2, 10),
      mats.hullSteel,
    );
    body.rotation.z = Math.PI / 4;
    group.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.9, 10), glowMat);
    nose.position.set(-1.05, 1.05, 0);
    nose.rotation.z = Math.PI / 4;
    group.add(nose);
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.08, 6, 16),
      mats.hazard,
    );
    band.rotation.y = Math.PI / 2;
    group.add(band);
  }

  group.scale.setScalar(1.25);
  return group;
}
