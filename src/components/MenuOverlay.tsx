import { Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import {
  FlightMode,
  GamePhase,
  SECTOR_MAPS,
  type GameSettings,
  type HudSnapshot,
} from '../game/types';

interface MenuOverlayProps {
  hud: HudSnapshot;
  settings: GameSettings;
  startSector: number;
  onChangeStartSector: (sector: number) => void;
  onStart: (mode?: FlightMode, startSector?: number) => void;
  onResume: () => void;
  onRestart: () => void;
  onNextSector: () => void;
  onUpdateSettings: (next: GameSettings) => void;
  onSwitchMode: (mode: FlightMode) => void;
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function MenuOverlay({
  hud,
  settings,
  startSector,
  onChangeStartSector,
  onStart,
  onResume,
  onRestart,
  onNextSector,
  onUpdateSettings,
  onSwitchMode,
}: MenuOverlayProps) {
  if (hud.phase === GamePhase.Playing) return null;
  const isNovice = settings.flightMode === FlightMode.Novice;
  const activeMap = SECTOR_MAPS.find((m) => m.sector === startSector) ?? SECTOR_MAPS[0];

  if (hud.phase === GamePhase.Title) {
    return (
      <div
        className="fixed inset-0 z-20 flex flex-col items-center overflow-y-auto px-6 py-8 text-center"
        style={{
          background:
            'radial-gradient(circle at center, rgba(9, 14, 22, 0.25) 0%, rgba(9, 14, 22, 0.78) 100%)',
        }}
      >
        <div className="my-auto flex w-full max-w-5xl flex-col items-center">
          <div className="max-w-xl">
            <h1
              className="font-display font-bold tracking-tight text-slate-50"
              style={{
                fontSize: 'clamp(2.5rem, 5.2vw, 4.35rem)',
                lineHeight: 1.04,
                textShadow: '0 8px 36px rgba(0, 0, 0, 0.75)',
              }}
            >
              Helios Drift
            </h1>
            <p className="mt-2.5 text-sm sm:text-base text-slate-300 max-w-md mx-auto">
              Six degrees of freedom combat inside an open subterranean mining basin. Destroy all four sector reactors and escape through the central gate.
            </p>

            {/* Segmented Flight Mode Selector */}
            <div
              className="mt-6 inline-flex items-center p-1"
              style={{
                background: 'rgba(9, 14, 22, 0.78)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
              }}
            >
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, flightMode: FlightMode.Novice })}
                className={`px-5 py-2 font-display text-xs font-semibold tracking-wide transition-colors whitespace-nowrap ${
                  isNovice
                    ? 'bg-cyan-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Novice Mode
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, flightMode: FlightMode.Standard })}
                className={`px-5 py-2 font-display text-xs font-semibold tracking-wide transition-colors whitespace-nowrap ${
                  !isNovice
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Standard Mode
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-300 max-w-md mx-auto">
              {isNovice
                ? 'Includes guided controls practice, auto-level horizon, softer inertia, and bots hold fire so you can practice aiming.'
                : 'Full unassisted 6 degrees of freedom flight with classic inertia and active enemy fire.'}
            </p>

            {/* Start-From Sector Selector (for terrain evaluation) */}
            <div className="mt-4 flex flex-col items-center">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                Start From
              </div>
              <div
                className="inline-flex flex-wrap items-center justify-center gap-0.5 p-1"
                style={{
                  background: 'rgba(9, 14, 22, 0.78)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                }}
              >
                {SECTOR_MAPS.map((m) => {
                  const selected = m.sector === startSector;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onChangeStartSector(m.sector)}
                      className={`px-3 py-1.5 font-display text-[11px] font-semibold tracking-wide transition-colors whitespace-nowrap ${
                        selected
                          ? 'bg-slate-100 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {m.sector} · {m.shortName}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-400 max-w-md mx-auto">
                {activeMap.summary}
              </p>
            </div>

            <div className="mt-5 flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => onStart(settings.flightMode, startSector)}
                className="inline-flex items-center gap-2.5 px-8 py-3 font-display text-base font-bold tracking-wide text-slate-950 bg-amber-400 hover:bg-amber-300 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap"
                style={{
                  background: 'rgba(9, 14, 22, 0.72)',
                  border: '1px solid rgba(255, 255, 255, 0.16)',
                }}
                aria-label={settings.muted ? 'Unmute audio' : 'Mute audio'}
              >
                {settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                {settings.muted ? 'Muted' : 'Audio On'}
              </button>
            </div>

            <div className="mt-5 text-xs text-slate-300 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
              <span>WASD Move</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>Space / C Up &amp; Down</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>Q / E Roll</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>Mouse Look &amp; Fire</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>Right Click Missile</span>
            </div>

            {(hud.bestScore > 0 || hud.bestTime !== null) && (
              <div className="mt-3 font-display text-xs text-amber-300 flex items-center justify-center gap-3 tabular-nums">
                {hud.bestScore > 0 && <span>Best Score {hud.bestScore.toLocaleString()}</span>}
                {hud.bestScore > 0 && hud.bestTime !== null && (
                  <span className="text-slate-600" aria-hidden="true">·</span>
                )}
                {hud.bestTime !== null && <span>Fastest Run {formatTime(hud.bestTime)}</span>}
              </div>
            )}
          </div>

          {/* Field Guide */}
          <div
            className="mt-7 w-full text-left"
            style={{
              background: 'rgba(9, 14, 22, 0.82)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
            }}
          >
            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-white/10">
              {/* Column 1: Hostile Units */}
              <div className="p-5">
                <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-rose-400">
                  Hostile Units
                </h2>
                <ul className="mt-3.5 space-y-3.5">
                  <li className="flex items-start gap-3">
                    <svg viewBox="0 0 28 28" className="w-7 h-7 shrink-0 mt-0.5" aria-hidden="true">
                      <polygon points="14,3 23,19 14,16 5,19" fill="#334155" stroke="#94a3b8" strokeWidth="1.2" />
                      <polygon points="14,16 10,25 18,25" fill="#1e293b" stroke="#64748b" strokeWidth="1" />
                      <circle cx="14" cy="13" r="3.4" fill="#ef4444" />
                      <circle cx="14" cy="13" r="1.4" fill="#fecaca" />
                    </svg>
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">Stinger Drone</span>
                        <span className="font-display text-[11px] text-slate-400 tabular-nums">150 pts</span>
                      </div>
                      <p className="text-[11px] leading-snug text-slate-400 mt-0.5">
                        Fast tri-wing interceptor with a crimson optic that orbits close to flank you.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <svg viewBox="0 0 28 28" className="w-7 h-7 shrink-0 mt-0.5" aria-hidden="true">
                      <rect x="6" y="7" width="16" height="14" rx="2" fill="#334155" stroke="#94a3b8" strokeWidth="1.2" />
                      <rect x="2" y="10" width="4" height="9" fill="#1e293b" stroke="#64748b" strokeWidth="1" />
                      <rect x="22" y="10" width="4" height="9" fill="#1e293b" stroke="#64748b" strokeWidth="1" />
                      <rect x="9" y="11" width="10" height="3.2" fill="#f59e0b" />
                      <line x1="6" y1="18.5" x2="22" y2="18.5" stroke="#fbbf24" strokeWidth="2" strokeDasharray="3 2" />
                    </svg>
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">Heavy Driller</span>
                        <span className="font-display text-[11px] text-slate-400 tabular-nums">250 pts</span>
                      </div>
                      <p className="text-[11px] leading-snug text-slate-400 mt-0.5">
                        Armored gunship with an amber eye slit, hazard bumper, and twin side cannons.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <svg viewBox="0 0 28 28" className="w-7 h-7 shrink-0 mt-0.5" aria-hidden="true">
                      <rect x="7" y="19" width="14" height="5" fill="#1e293b" stroke="#64748b" strokeWidth="1.1" />
                      <line x1="7" y1="19" x2="21" y2="19" stroke="#f59e0b" strokeWidth="1.8" />
                      <circle cx="14" cy="13" r="6" fill="#334155" stroke="#94a3b8" strokeWidth="1.2" />
                      <circle cx="14" cy="13" r="2.6" fill="#38bdf8" />
                      <line x1="10" y1="7" x2="10" y2="3" stroke="#cbd5e1" strokeWidth="2" />
                      <line x1="18" y1="7" x2="18" y2="3" stroke="#cbd5e1" strokeWidth="2" />
                    </svg>
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">Laser Turret</span>
                        <span className="font-display text-[11px] text-slate-400 tabular-nums">180 pts</span>
                      </div>
                      <p className="text-[11px] leading-snug text-slate-400 mt-0.5">
                        Stationary pedestal cannon with a cyan lens guarding the lanes to each reactor.
                      </p>
                    </div>
                  </li>
                </ul>
              </div>

              {/* Column 2: Supply Canisters */}
              <div className="p-5">
                <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  Supply Canisters
                </h2>
                <ul className="mt-3.5 space-y-3.5">
                  <li className="flex items-start gap-3">
                    <svg viewBox="0 0 28 28" className="w-7 h-7 shrink-0 mt-0.5" aria-hidden="true">
                      <ellipse cx="14" cy="14" rx="10" ry="4" fill="none" stroke="#94a3b8" strokeWidth="1.4" transform="rotate(-22 14 14)" />
                      <polygon points="14,4 21,14 14,24 7,14" fill="#10b981" stroke="#a7f3d0" strokeWidth="1.1" />
                    </svg>
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">Shield Cell</span>
                        <span className="font-display text-[11px] text-emerald-300 tabular-nums">+28%</span>
                      </div>
                      <p className="text-[11px] leading-snug text-slate-400 mt-0.5">
                        Emerald diamond with a metal ring. Repairs hull shields or awards +75 bonus if full.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <svg viewBox="0 0 28 28" className="w-7 h-7 shrink-0 mt-0.5" aria-hidden="true">
                      <rect x="9" y="4" width="10" height="4" fill="#475569" stroke="#94a3b8" strokeWidth="1" />
                      <polygon points="14,8 21,14 14,20 7,14" fill="#0ea5e9" stroke="#bae6fd" strokeWidth="1.1" />
                      <rect x="9" y="20" width="10" height="4" fill="#475569" stroke="#94a3b8" strokeWidth="1" />
                    </svg>
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">Energy Cell</span>
                        <span className="font-display text-[11px] text-cyan-300 tabular-nums">+45%</span>
                      </div>
                      <p className="text-[11px] leading-snug text-slate-400 mt-0.5">
                        Glowing cyan core with steel caps. Recharges lasers and refills afterburner boost.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <svg viewBox="0 0 28 28" className="w-7 h-7 shrink-0 mt-0.5" aria-hidden="true">
                      <polygon points="14,3 19,10 9,10" fill="#f59e0b" stroke="#fde68a" strokeWidth="1" />
                      <rect x="9" y="10" width="10" height="13" fill="#475569" stroke="#94a3b8" strokeWidth="1.1" />
                      <rect x="9" y="14.5" width="10" height="3.2" fill="#fbbf24" />
                      <line x1="9" y1="23" x2="19" y2="23" stroke="#cbd5e1" strokeWidth="1.5" />
                    </svg>
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">Missile Canister</span>
                        <span className="font-display text-[11px] text-amber-300 tabular-nums">+3</span>
                      </div>
                      <p className="text-[11px] leading-snug text-slate-400 mt-0.5">
                        Amber-tipped canister with hazard stripe. Dropped by destroyed units and pulled in when flying near.
                      </p>
                    </div>
                  </li>
                </ul>
              </div>

              {/* Column 3: Objectives & Landmarks */}
              <div className="p-5">
                <h2 className="font-display text-xs font-semibold uppercase tracking-wider text-amber-400">
                  Targets &amp; Landmarks
                </h2>
                <ul className="mt-3.5 space-y-3">
                  <li className="flex items-start gap-3">
                    <svg viewBox="0 0 28 28" className="w-7 h-7 shrink-0 mt-0.5" aria-hidden="true">
                      <rect x="7" y="21" width="14" height="3.5" fill="#334155" stroke="#f59e0b" strokeWidth="0.9" />
                      <circle cx="14" cy="13" r="8.5" fill="none" stroke="#94a3b8" strokeWidth="1.2" strokeDasharray="4 2.5" />
                      <circle cx="14" cy="13" r="5" fill="#f97316" />
                      <circle cx="14" cy="13" r="2.4" fill="#fef08a" />
                    </svg>
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">Sector Reactor Core</span>
                        <span className="font-display text-[11px] text-amber-300 tabular-nums">1,000 pts</span>
                      </div>
                      <p className="text-[11px] leading-snug text-slate-400 mt-0.5">
                        Primary destructible target inside a rotating cage. Clear all four to unlock the gate.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <svg viewBox="0 0 28 28" className="w-7 h-7 shrink-0 mt-0.5" aria-hidden="true">
                      <circle cx="14" cy="14" r="10.5" fill="none" stroke="#64748b" strokeWidth="2.2" />
                      <circle cx="14" cy="14" r="7.2" fill="rgba(16,185,129,0.22)" stroke="#34d399" strokeWidth="1.5" />
                      <circle cx="14" cy="14" r="3.2" fill="#22d3ee" />
                    </svg>
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">Extraction Gate</span>
                        <span className="font-display text-[11px] text-emerald-300 tabular-nums">1,500 pts</span>
                      </div>
                      <p className="text-[11px] leading-snug text-slate-400 mt-0.5">
                        Central ring portal. Shifts from amber to glowing emerald-cyan once reactors fall.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <svg viewBox="0 0 28 28" className="w-7 h-7 shrink-0 mt-0.5" aria-hidden="true">
                      <polygon points="9,4 19,4 24,9 24,19 19,24 9,24 4,19 4,9" fill="none" stroke="#475569" strokeWidth="2.6" />
                      <polygon points="9,4 19,4 24,9 24,19 19,24 9,24 4,19 4,9" fill="none" stroke="#38bdf8" strokeWidth="1" strokeDasharray="6 4" />
                    </svg>
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-slate-100">Guide Rings</span>
                      <p className="text-[11px] leading-snug text-slate-400 mt-0.5">
                        Lit octagonal arches marking the flight corridors from center to each reactor.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <svg viewBox="0 0 28 28" className="w-7 h-7 shrink-0 mt-0.5" aria-hidden="true">
                      <polygon points="14,3 19,16 14,24 9,16" fill="#0284c7" stroke="#7dd3fc" strokeWidth="1" />
                      <polygon points="6,11 11,18 8,24 4,19" fill="#0369a1" stroke="#38bdf8" strokeWidth="0.9" />
                      <polygon points="22,12 24,19 20,24 17,18" fill="#0369a1" stroke="#38bdf8" strokeWidth="0.9" />
                    </svg>
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-slate-100">Crystal Ore Clusters</span>
                      <p className="text-[11px] leading-snug text-slate-400 mt-0.5">
                        Glowing blue mineral shards lining cavern ledges and walls as natural landmarks.
                      </p>
                    </div>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (hud.phase === GamePhase.Paused) {
    return (
      <div
        className="fixed inset-0 z-20 flex items-center justify-center px-4"
        style={{ background: 'rgba(9, 14, 22, 0.68)' }}
      >
        <div
          className="w-full max-w-md p-7"
          style={{
            background: 'rgba(13, 20, 30, 0.96)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
          }}
        >
          <h2 className="font-display text-2xl font-bold text-slate-50">Paused</h2>
          <p className="text-xs text-slate-400 mt-1 tabular-nums">
            Sector {hud.sector} ({hud.sectorName}) · Cores {hud.coresDestroyed}/{hud.coresTotal} · Score{' '}
            {hud.score.toLocaleString()}
          </p>

          <div className="mt-6 space-y-4 border-t border-white/10 pt-5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-300">Flight Mode</span>
              <div className="flex items-center bg-white/5 p-0.5 border border-white/10">
                <button
                  type="button"
                  onClick={() => onSwitchMode(FlightMode.Novice)}
                  className={`px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    isNovice
                      ? 'bg-cyan-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Novice
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchMode(FlightMode.Standard)}
                  className={`px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    !isNovice
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Standard
                </button>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-300 mb-2">
                <span>Mouse Sensitivity</span>
                <span className="font-display tabular-nums">
                  {settings.mouseSensitivity.toFixed(1)}x
                </span>
              </div>
              <input
                type="range"
                min="0.3"
                max="2.5"
                step="0.1"
                value={settings.mouseSensitivity}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    mouseSensitivity: parseFloat(e.target.value),
                  })
                }
                className="hud-slider w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-slate-300 mb-2">
                <span>Field of View</span>
                <span className="font-display tabular-nums">{settings.fov}°</span>
              </div>
              <input
                type="range"
                min="62"
                max="94"
                step="2"
                value={settings.fov}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, fov: parseInt(e.target.value, 10) })
                }
                className="hud-slider w-full"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-slate-300">Invert Pitch (Y Axis)</span>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, invertY: !settings.invertY })}
                className={`px-3 py-1 text-xs font-medium transition-colors ${
                  settings.invertY
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-white/10 text-slate-300 hover:bg-white/15'
                }`}
              >
                {settings.invertY ? 'Inverted' : 'Standard'}
              </button>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-300">Sound Effects &amp; Thruster Hum</span>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
                className={`px-3 py-1 text-xs font-medium transition-colors ${
                  settings.muted
                    ? 'bg-white/10 text-slate-400'
                    : 'bg-cyan-400/20 text-cyan-200'
                }`}
              >
                {settings.muted ? 'Muted' : 'On'}
              </button>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-white/10 text-[11px] text-slate-400 grid grid-cols-2 gap-y-1.5 gap-x-4">
            <span>WASD · Thrust &amp; Strafe</span>
            <span>Space / C · Slide Up / Down</span>
            <span>Q / E · Roll Left / Right</span>
            <span>Shift · Afterburner Boost</span>
            <span>LMB / F · Twin Lasers</span>
            <span>RMB / G · Homing Missile</span>
            <span>X / Tab · Auto-Level Horizon</span>
            <span>H · Toggle Headlight</span>
          </div>

          <div className="mt-6 flex items-center gap-3">
            <button
              type="button"
              onClick={onResume}
              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 font-display text-sm font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              Resume
            </button>
            <button
              type="button"
              onClick={onRestart}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-200 hover:text-white bg-white/10 hover:bg-white/15 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Restart
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isVictory = hud.phase === GamePhase.Victory;
  return (
    <div
      className="fixed inset-0 z-20 flex items-center justify-center px-4"
      style={{ background: 'rgba(9, 14, 22, 0.72)' }}
    >
      <div
        className="w-full max-w-md p-8 text-center"
        style={{
          background: 'rgba(13, 20, 30, 0.96)',
          border: `1px solid ${
            isVictory ? 'rgba(52, 211, 153, 0.4)' : 'rgba(239, 68, 68, 0.4)'
          }`,
        }}
      >
        <h2
          className={`font-display text-3xl font-bold ${
            isVictory ? 'text-emerald-400' : 'text-red-400'
          }`}
        >
          {isVictory ? `Sector ${hud.sector} Cleared` : 'Hull Breached'}
        </h2>
        <p className="text-sm text-slate-300 mt-2">
          {isVictory
            ? `${hud.sectorName} secured — all four reactors neutralized.`
            : `Your ship shields failed inside ${hud.sectorName}.`}
        </p>

        <div className="mt-6 grid grid-cols-2 gap-4 py-4 border-y border-white/10 font-display tabular-nums">
          <div>
            <div className="text-[11px] text-slate-400 font-body">Score</div>
            <div className="text-xl font-bold text-slate-100">
              {hud.score.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400 font-body">Best Score</div>
            <div className="text-xl font-bold text-amber-400">
              {hud.bestScore.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400 font-body">Drones Destroyed</div>
            <div className="text-lg font-bold text-slate-200">{hud.dronesDestroyed}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400 font-body">Time</div>
            <div className="text-lg font-bold text-slate-200">
              {formatTime(hud.elapsedTime)}
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-center gap-3">
          {isVictory ? (
            <button
              type="button"
              onClick={onNextSector}
              className="flex-1 inline-flex items-center justify-center gap-2 py-3 font-display text-sm font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              Next Sector
            </button>
          ) : null}
          <button
            type="button"
            onClick={onRestart}
            className={`inline-flex items-center justify-center gap-2 px-6 py-3 font-display text-sm font-bold transition-colors ${
              isVictory
                ? 'bg-white/10 text-slate-100 hover:bg-white/15'
                : 'flex-1 bg-amber-400 text-slate-950 hover:bg-amber-300'
            }`}
          >
            <RotateCcw className="w-4 h-4" />
            {isVictory ? 'Restart' : 'Play Again'}
          </button>
        </div>
      </div>
    </div>
  );
}
