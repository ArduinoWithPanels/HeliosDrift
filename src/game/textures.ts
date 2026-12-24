import * as THREE from 'three';

export interface ProceduralTextureSet {
  rockMap: THREE.CanvasTexture;
  rockNormal: THREE.CanvasTexture;
  rockRoughness: THREE.CanvasTexture;
  metalMap: THREE.CanvasTexture;
  metalNormal: THREE.CanvasTexture;
  metalRoughness: THREE.CanvasTexture;
  hazardMap: THREE.CanvasTexture;
  reactorMap: THREE.CanvasTexture;
  reactorEmissive: THREE.CanvasTexture;
  glowSprite: THREE.CanvasTexture;
  sparkSprite: THREE.CanvasTexture;
  smokeSprite: THREE.CanvasTexture;
  dispose: () => void;
}

// Fast deterministic seeded PRNG (mulberry32)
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

// Tileable 2D value noise using periodic lattice
function makePeriodicNoise(gridSize: number, seed: number) {
  const rng = makeRng(seed);
  const grid = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < grid.length; i++) grid[i] = rng();

  const sample = (u: number, v: number): number => {
    const x = (((u % 1) + 1) % 1) * gridSize;
    const y = (((v % 1) + 1) % 1) * gridSize;
    const x0 = Math.floor(x) % gridSize;
    const y0 = Math.floor(y) % gridSize;
    const x1 = (x0 + 1) % gridSize;
    const y1 = (y0 + 1) % gridSize;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = grid[y0 * gridSize + x0];
    const n10 = grid[y0 * gridSize + x1];
    const n01 = grid[y1 * gridSize + x0];
    const n11 = grid[y1 * gridSize + x1];
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };

  return sample;
}

// Generate normal map canvas from a scalar heightfield (0..1)
function heightToNormalTexture(
  height: Float32Array,
  size: number,
  strength: number,
  anisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const at = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sobel filter for crisp bevel/rock normal detail
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildRockTextures(anisotropy: number) {
  const size = 512;
  const n1 = makePeriodicNoise(8, 101);
  const n2 = makePeriodicNoise(16, 202);
  const n3 = makePeriodicNoise(32, 303);
  const n4 = makePeriodicNoise(64, 404);
  const nVein = makePeriodicNoise(12, 505);

  const height = new Float32Array(size * size);
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Stratified horizontal rock bands warped by noise
      const warp = (n1(u, v) - 0.5) * 0.14;
      const strata = Math.sin((v + warp) * Math.PI * 10) * 0.5 + 0.5;
      const ridge = 1.0 - Math.abs(n2(u, v) * 2 - 1);
      const detail = n3(u, v) * 0.55 + n4(u, v) * 0.3;

      const h = Math.min(1, Math.max(0, ridge * 0.42 + strata * 0.28 + detail * 0.3));
      height[y * size + x] = h;

      // Subtle mineral rust/ochre seams inside crevices
      const vein = Math.max(0, 1.0 - Math.abs(nVein(u, v * 0.5) - 0.48) * 14);

      const baseR = 44 + h * 46 + strata * 10 + vein * 48;
      const baseG = 50 + h * 44 + strata * 6 + vein * 22;
      const baseB = 60 + h * 46 - strata * 4 - vein * 12;

      const idx = (y * size + x) * 4;
      cImg.data[idx] = Math.min(255, Math.max(0, Math.round(baseR)));
      cImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(baseG)));
      cImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(baseB)));
      cImg.data[idx + 3] = 255;

      // Matte crevices, slightly smoother exposed mineral facets
      const roughVal = Math.round(235 - h * 65 - vein * 30);
      rImg.data[idx] = roughVal;
      rImg.data[idx + 1] = roughVal;
      rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const rockMap = new THREE.CanvasTexture(colorCanvas);
  rockMap.wrapS = THREE.RepeatWrapping;
  rockMap.wrapT = THREE.RepeatWrapping;
  rockMap.colorSpace = THREE.SRGBColorSpace;
  rockMap.anisotropy = anisotropy;

  const rockRoughness = new THREE.CanvasTexture(roughCanvas);
  rockRoughness.wrapS = THREE.RepeatWrapping;
  rockRoughness.wrapT = THREE.RepeatWrapping;
  rockRoughness.colorSpace = THREE.NoColorSpace;
  rockRoughness.anisotropy = anisotropy;

  const rockNormal = heightToNormalTexture(height, size, 3.8, anisotropy);
  return { rockMap, rockNormal, rockRoughness };
}

function buildMetalTextures(anisotropy: number) {
  const size = 512;
  const rng = makeRng(777);
  const grime = makePeriodicNoise(16, 808);
  const scratch = makePeriodicNoise(64, 909);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const hCanvas = document.createElement('canvas');
  hCanvas.width = size;
  hCanvas.height = size;
  const hCtx = hCanvas.getContext('2d')!;

  // Base gunmetal plate fill
  ctx.fillStyle = '#475361';
  ctx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#7e7e7e';
  rCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#909090';
  hCtx.fillRect(0, 0, size, size);

  // Subtle brushed metal & grime pass
  const cData = ctx.getImageData(0, 0, size, size);
  const rData = rCtx.getImageData(0, 0, size, size);
  const hData = hCtx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const g = grime(u, v);
      const s = scratch(u * 2, v * 0.25);
      const delta = (g - 0.5) * 26 + (s - 0.5) * 14;
      const idx = (y * size + x) * 4;
      cData.data[idx] = Math.min(255, Math.max(0, cData.data[idx] + delta));
      cData.data[idx + 1] = Math.min(255, Math.max(0, cData.data[idx + 1] + delta));
      cData.data[idx + 2] = Math.min(255, Math.max(0, cData.data[idx + 2] + delta * 1.05));
      const rv = Math.min(255, Math.max(55, Math.round(105 + (g - 0.5) * 90 + (s - 0.5) * 30)));
      rData.data[idx] = rData.data[idx + 1] = rData.data[idx + 2] = rv;
      const hv = Math.min(255, Math.max(0, Math.round(145 + (s - 0.5) * 24)));
      hData.data[idx] = hData.data[idx + 1] = hData.data[idx + 2] = hv;
    }
  }
  ctx.putImageData(cData, 0, 0);
  rCtx.putImageData(rData, 0, 0);
  hCtx.putImageData(hData, 0, 0);

  // Panel grid seams (2x2 large industrial hull plates with inset bevels)
  const drawPanel = (px: number, py: number, pw: number, ph: number) => {
    ctx.strokeStyle = '#1b222c';
    ctx.lineWidth = 5;
    ctx.strokeRect(px + 2, py + 2, pw - 4, ph - 4);
    ctx.strokeStyle = 'rgba(190, 210, 232, 0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 7, py + 7, pw - 14, ph - 14);

    rCtx.strokeStyle = '#d8d8d8';
    rCtx.lineWidth = 6;
    rCtx.strokeRect(px + 2, py + 2, pw - 4, ph - 4);

    hCtx.strokeStyle = '#262626';
    hCtx.lineWidth = 6;
    hCtx.strokeRect(px + 2, py + 2, pw - 4, ph - 4);
    hCtx.strokeStyle = '#dcdcdc';
    hCtx.lineWidth = 3;
    hCtx.strokeRect(px + 7, py + 7, pw - 14, ph - 14);

    // Subtle inset hatch
    const ix = px + 26;
    const iy = py + 26;
    const iw = pw - 52;
    const ih = ph - 52;
    if (rng() > 0.35) {
      ctx.fillStyle = 'rgba(30, 38, 48, 0.28)';
      ctx.fillRect(ix, iy, iw, ih);
      ctx.strokeStyle = 'rgba(18, 24, 32, 0.7)';
      ctx.lineWidth = 2;
      ctx.strokeRect(ix, iy, iw, ih);
      hCtx.strokeStyle = '#484848';
      hCtx.lineWidth = 3;
      hCtx.strokeRect(ix, iy, iw, ih);
    }

    // Corner & edge rivets
    const rivetOffsets = [16, pw / 2, pw - 16];
    for (const rx of rivetOffsets) {
      for (const ry of [16, ph - 16]) {
        ctx.fillStyle = '#26303c';
        ctx.beginPath();
        ctx.arc(px + rx, py + ry, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#7c8ea3';
        ctx.beginPath();
        ctx.arc(px + rx - 0.8, py + ry - 0.8, 1.8, 0, Math.PI * 2);
        ctx.fill();

        hCtx.fillStyle = '#f5f5f5';
        hCtx.beginPath();
        hCtx.arc(px + rx, py + ry, 3.4, 0, Math.PI * 2);
        hCtx.fill();
      }
    }
  };

  drawPanel(0, 0, 256, 256);
  drawPanel(256, 0, 256, 256);
  drawPanel(0, 256, 256, 128);
  drawPanel(256, 256, 256, 128);
  drawPanel(0, 384, 512, 128);

  // Extract heightfield
  const finalH = hCtx.getImageData(0, 0, size, size).data;
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) height[i] = finalH[i * 4] / 255;

  const metalMap = new THREE.CanvasTexture(colorCanvas);
  metalMap.wrapS = THREE.RepeatWrapping;
  metalMap.wrapT = THREE.RepeatWrapping;
  metalMap.colorSpace = THREE.SRGBColorSpace;
  metalMap.anisotropy = anisotropy;

  const metalRoughness = new THREE.CanvasTexture(roughCanvas);
  metalRoughness.wrapS = THREE.RepeatWrapping;
  metalRoughness.wrapT = THREE.RepeatWrapping;
  metalRoughness.colorSpace = THREE.NoColorSpace;
  metalRoughness.anisotropy = anisotropy;

  const metalNormal = heightToNormalTexture(height, size, 2.8, anisotropy);
  return { metalMap, metalNormal, metalRoughness };
}

function buildHazardTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#d98a18';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#181e27';
  const stripe = 32;
  for (let i = -size; i < size * 2; i += stripe * 2) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + stripe, 0);
    ctx.lineTo(i + stripe - size, size);
    ctx.lineTo(i - size, size);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle grime wear overlay
  const rng = makeRng(4242);
  for (let i = 0; i < 650; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 1 + rng() * 5;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(20,24,30,0.2)' : 'rgba(245,200,120,0.12)';
    ctx.fillRect(x, y, s, s * 0.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildReactorTextures(anisotropy: number) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const eCtx = emCanvas.getContext('2d')!;

  ctx.fillStyle = '#252b36';
  ctx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Horizontal glowing plasma channels framed by dark steel ribs
  const bands = 6;
  const step = size / bands;
  for (let i = 0; i < bands; i++) {
    const y = i * step + 10;
    const bh = step - 20;
    const grad = ctx.createLinearGradient(0, y, 0, y + bh);
    grad.addColorStop(0, '#ff6a00');
    grad.addColorStop(0.5, '#ffe08a');
    grad.addColorStop(1, '#ff6a00');
    ctx.fillStyle = grad;
    ctx.fillRect(10, y, size - 20, bh);
    eCtx.fillStyle = grad;
    eCtx.fillRect(10, y, size - 20, bh);
  }

  // Vertical reinforcing struts
  ctx.fillStyle = '#1b2029';
  eCtx.fillStyle = '#000000';
  for (let x = 0; x < size; x += 64) {
    ctx.fillRect(x, 0, 14, size);
    eCtx.fillRect(x, 0, 14, size);
  }

  const reactorMap = new THREE.CanvasTexture(canvas);
  reactorMap.wrapS = THREE.RepeatWrapping;
  reactorMap.wrapT = THREE.RepeatWrapping;
  reactorMap.colorSpace = THREE.SRGBColorSpace;
  reactorMap.anisotropy = anisotropy;

  const reactorEmissive = new THREE.CanvasTexture(emCanvas);
  reactorEmissive.wrapS = THREE.RepeatWrapping;
  reactorEmissive.wrapT = THREE.RepeatWrapping;
  reactorEmissive.colorSpace = THREE.SRGBColorSpace;
  reactorEmissive.anisotropy = anisotropy;

  return { reactorMap, reactorEmissive };
}

function buildRadialSprite(
  stops: Array<[number, string]>,
  size = 128,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createProceduralTextures(
  renderer: THREE.WebGLRenderer,
): ProceduralTextureSet {
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  const { rockMap, rockNormal, rockRoughness } = buildRockTextures(anisotropy);
  const { metalMap, metalNormal, metalRoughness } = buildMetalTextures(anisotropy);
  const hazardMap = buildHazardTexture(anisotropy);
  const { reactorMap, reactorEmissive } = buildReactorTextures(anisotropy);

  const glowSprite = buildRadialSprite([
    [0.0, 'rgba(255, 255, 255, 1.0)'],
    [0.18, 'rgba(255, 240, 210, 0.85)'],
    [0.45, 'rgba(255, 190, 120, 0.28)'],
    [1.0, 'rgba(255, 140, 60, 0.0)'],
  ]);

  const sparkSprite = buildRadialSprite([
    [0.0, 'rgba(255, 255, 255, 1.0)'],
    [0.35, 'rgba(255, 245, 200, 0.9)'],
    [0.7, 'rgba(255, 160, 60, 0.2)'],
    [1.0, 'rgba(0, 0, 0, 0.0)'],
  ]);

  const smokeSprite = buildRadialSprite([
    [0.0, 'rgba(220, 226, 236, 0.65)'],
    [0.45, 'rgba(130, 142, 158, 0.32)'],
    [1.0, 'rgba(40, 48, 58, 0.0)'],
  ]);

  return {
    rockMap,
    rockNormal,
    rockRoughness,
    metalMap,
    metalNormal,
    metalRoughness,
    hazardMap,
    reactorMap,
    reactorEmissive,
    glowSprite,
    sparkSprite,
    smokeSprite,
    dispose: () => {
      rockMap.dispose();
      rockNormal.dispose();
      rockRoughness.dispose();
      metalMap.dispose();
      metalNormal.dispose();
      metalRoughness.dispose();
      hazardMap.dispose();
      reactorMap.dispose();
      reactorEmissive.dispose();
      glowSprite.dispose();
      sparkSprite.dispose();
      smokeSprite.dispose();
    },
  };
}
