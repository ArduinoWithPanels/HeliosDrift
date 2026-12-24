export enum GamePhase {
  Title = 'title',
  Playing = 'playing',
  Paused = 'paused',
  Victory = 'victory',
  GameOver = 'gameover',
}

export enum FlightMode {
  Novice = 'novice',
  Standard = 'standard',
}

export interface TrainingStep {
  id: string;
  label: string;
  keys: string;
  done: boolean;
}

export enum EnemyKind {
  Stinger = 'stinger',
  Driller = 'driller',
  Turret = 'turret',
}

export enum PickupKind {
  Shield = 'shield',
  Energy = 'energy',
  Missile = 'missile',
}

export interface RadarBlip {
  x: number; // normalized -1..1 (right)
  z: number; // normalized -1..1 (forward = negative z in display)
  y: number; // normalized -1..1 (up/down elevation)
  kind: 'core' | 'enemy' | 'pickup' | 'gate';
}

export interface TargetIndicator {
  id: string;
  label: string;
  distance: number;
  screenX: number; // 0..1
  screenY: number; // 0..1
  onScreen: boolean;
  kind: 'core' | 'gate';
  hpRatio?: number;
}

export type SectorLayoutId = 'basin' | 'silo' | 'twin_lobes' | 'maze' | 'smelter';

export interface SectorMapDef {
  sector: number;
  id: SectorLayoutId;
  name: string;
  shortName: string;
  summary: string;
}

export const SECTOR_MAPS: SectorMapDef[] = [
  {
    sector: 1,
    id: 'basin',
    name: 'Extraction Basin',
    shortName: 'Basin',
    summary: 'Open basalt dome with central refinery pillars and blue crystal pockets.',
  },
  {
    sector: 2,
    id: 'silo',
    name: 'Quarry Silo',
    shortName: 'Silo',
    summary: 'Deep vertical strip-mine shaft with terraced walls and stacked reactors.',
  },
  {
    sector: 3,
    id: 'twin_lobes',
    name: 'Twin Ore Lobes',
    shortName: 'Twin Lobes',
    summary: 'Dual mineral caverns linked by a lit bore tunnel through the central gate.',
  },
  {
    sector: 4,
    id: 'maze',
    name: 'Drift Maze',
    shortName: 'Drift Maze',
    summary: 'Spacious mining corridor grid with guide-lit lanes and corner reactor vaults.',
  },
  {
    sector: 5,
    id: 'smelter',
    name: 'Magma Smelter',
    shortName: 'Smelter',
    summary: 'Volcanic foundry dome spanning a glowing magma basin and steel gantries.',
  },
];

export function getSectorMap(sectorNum: number): SectorMapDef {
  const idx = ((Math.max(1, sectorNum) - 1) % SECTOR_MAPS.length + SECTOR_MAPS.length) % SECTOR_MAPS.length;
  return SECTOR_MAPS[idx];
}

export interface HudSnapshot {
  phase: GamePhase;
  shield: number;
  maxShield: number;
  energy: number;
  maxEnergy: number;
  missiles: number;
  maxMissiles: number;
  speed: number;
  boostCharge: number; // 0..1
  boosting: boolean;
  coresDestroyed: number;
  coresTotal: number;
  gateOpen: boolean;
  dronesDestroyed: number;
  score: number;
  bestScore: number;
  sector: number;
  sectorName: string;
  elapsedTime: number;
  bestTime: number | null;
  rollDeg: number;
  pitchDeg: number;
  headingDeg: number;
  headlightOn: boolean;
  pointerLocked: boolean;
  damageFlash: number; // 0..1
  pickupFlash: 'none' | 'shield' | 'energy' | 'missile';
  pickupFlashAlpha: number;
  hitMarker: number; // 0..1
  lockOnTarget: boolean;
  noticeText: string;
  noticeAlpha: number;
  radarBlips: RadarBlip[];
  targets: TargetIndicator[];
  weaponHeat: number; // 0..1
  hullWarning: boolean;
  flightMode: FlightMode;
  autoLeveling: boolean;
  trainingSteps: TrainingStep[];
  trainingComplete: boolean;
  targetInfo: { label: string; hp: number; maxHp: number } | null;
}

export interface GameSettings {
  mouseSensitivity: number;
  invertY: boolean;
  muted: boolean;
  fov: number;
  flightMode: FlightMode;
}

export interface StoredProgress {
  bestScore: number;
  bestTime: number | null;
  highestSector: number;
}

export const DEFAULT_SETTINGS: GameSettings = {
  mouseSensitivity: 1.0,
  invertY: false,
  muted: false,
  fov: 74,
  flightMode: FlightMode.Novice,
};

const STORAGE_KEY_SETTINGS = 'helios_drift_settings_v1';
const STORAGE_KEY_PROGRESS = 'helios_drift_progress_v1';

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SETTINGS);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      mouseSensitivity:
        typeof parsed.mouseSensitivity === 'number'
          ? Math.min(2.5, Math.max(0.3, parsed.mouseSensitivity))
          : DEFAULT_SETTINGS.mouseSensitivity,
      invertY: Boolean(parsed.invertY),
      muted: Boolean(parsed.muted),
      fov:
        typeof parsed.fov === 'number'
          ? Math.min(95, Math.max(60, parsed.fov))
          : DEFAULT_SETTINGS.fov,
      flightMode:
        parsed.flightMode === FlightMode.Standard
          ? FlightMode.Standard
          : FlightMode.Novice,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadProgress(): StoredProgress {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PROGRESS);
    if (!raw) return { bestScore: 0, bestTime: null, highestSector: 1 };
    const parsed = JSON.parse(raw) as Partial<StoredProgress>;
    return {
      bestScore: typeof parsed.bestScore === 'number' ? parsed.bestScore : 0,
      bestTime: typeof parsed.bestTime === 'number' ? parsed.bestTime : null,
      highestSector:
        typeof parsed.highestSector === 'number' ? parsed.highestSector : 1,
    };
  } catch {
    return { bestScore: 0, bestTime: null, highestSector: 1 };
  }
}

export function saveProgress(progress: StoredProgress): void {
  try {
    localStorage.setItem(STORAGE_KEY_PROGRESS, JSON.stringify(progress));
  } catch {
    // ignore storage quota errors
  }
}
