import { useCallback, useEffect, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { MenuOverlay } from './components/MenuOverlay';
import { HeliosEngine } from './game/engine';
import {
  DEFAULT_SETTINGS,
  FlightMode,
  GamePhase,
  loadProgress,
  loadSettings,
  saveSettings,
  type GameSettings,
  type HudSnapshot,
} from './game/types';

const INITIAL_PROGRESS = loadProgress();

const INITIAL_HUD: HudSnapshot = {
  phase: GamePhase.Title,
  shield: 100,
  maxShield: 100,
  energy: 100,
  maxEnergy: 100,
  missiles: 8,
  maxMissiles: 16,
  speed: 0,
  boostCharge: 1,
  boosting: false,
  coresDestroyed: 0,
  coresTotal: 4,
  gateOpen: false,
  dronesDestroyed: 0,
  score: 0,
  bestScore: INITIAL_PROGRESS.bestScore,
  sector: 1,
  sectorName: 'Extraction Basin',
  elapsedTime: 0,
  bestTime: INITIAL_PROGRESS.bestTime,
  rollDeg: 0,
  pitchDeg: 0,
  headingDeg: 0,
  headlightOn: true,
  pointerLocked: false,
  damageFlash: 0,
  pickupFlash: 'none',
  pickupFlashAlpha: 0,
  hitMarker: 0,
  lockOnTarget: false,
  noticeText: '',
  noticeAlpha: 0,
  radarBlips: [],
  targets: [],
  weaponHeat: 0,
  hullWarning: false,
  flightMode: FlightMode.Novice,
  autoLeveling: false,
  trainingSteps: [],
  trainingComplete: false,
  targetInfo: null,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<HeliosEngine | null>(null);

  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [startSector, setStartSector] = useState<number>(1);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const settingsRef = useRef<GameSettings>(settings);
  settingsRef.current = settings;

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new HeliosEngine(el, settingsRef.current, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    engineRef.current?.updateSettings(next);
  }, []);

  const handleToggleMute = useCallback(() => {
    const next = { ...settingsRef.current, muted: !settingsRef.current.muted };
    handleUpdateSettings(next);
  }, [handleUpdateSettings]);

  const handleStart = useCallback(
    (mode?: FlightMode, sectorOverride?: number) => {
      const target = sectorOverride ?? startSector;
      engineRef.current?.startGame(mode, target);
    },
    [startSector],
  );

  const handleSwitchMode = useCallback(
    (mode: FlightMode) => {
      const next = { ...settingsRef.current, flightMode: mode };
      setSettings(next);
      saveSettings(next);
      engineRef.current?.setFlightMode(mode);
    },
    [],
  );

  const handleResetTraining = useCallback(() => {
    engineRef.current?.resetTraining();
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.resumeGame();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.pauseGame();
  }, []);

  const handleRestart = useCallback(() => {
    engineRef.current?.restartSector();
  }, []);

  const handleNextSector = useCallback(() => {
    engineRef.current?.nextSector();
  }, []);

  const handleAutoLevel = useCallback(() => {
    engineRef.current?.triggerAutoLevel();
  }, []);

  const handleToggleHeadlight = useCallback(() => {
    engineRef.current?.toggleHeadlight();
  }, []);

  const handleRequestLock = useCallback(() => {
    engineRef.current?.requestLock();
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#090e16]">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {hud.phase === GamePhase.Playing && (
        <HudOverlay
          hud={hud}
          muted={settings.muted}
          onToggleMute={handleToggleMute}
          onToggleHeadlight={handleToggleHeadlight}
          onAutoLevel={handleAutoLevel}
          onPause={handlePause}
          onRequestLock={handleRequestLock}
          onSwitchMode={handleSwitchMode}
          onResetTraining={handleResetTraining}
        />
      )}

      <MenuOverlay
        hud={hud}
        settings={settings ?? DEFAULT_SETTINGS}
        startSector={startSector}
        onChangeStartSector={setStartSector}
        onStart={handleStart}
        onResume={handleResume}
        onRestart={handleRestart}
        onNextSector={handleNextSector}
        onUpdateSettings={handleUpdateSettings}
        onSwitchMode={handleSwitchMode}
      />
    </div>
  );
}
