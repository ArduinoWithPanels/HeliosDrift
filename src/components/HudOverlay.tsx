import {
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Lightbulb,
  LightbulbOff,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useState } from 'react';
import { FlightMode, type HudSnapshot } from '../game/types';

interface HudOverlayProps {
  hud: HudSnapshot;
  muted: boolean;
  onToggleMute: () => void;
  onToggleHeadlight: () => void;
  onAutoLevel: () => void;
  onPause: () => void;
  onRequestLock: () => void;
  onSwitchMode: (mode: FlightMode) => void;
  onResetTraining: () => void;
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function HudOverlay({
  hud,
  muted,
  onToggleMute,
  onToggleHeadlight,
  onAutoLevel,
  onPause,
  onRequestLock,
  onSwitchMode,
  onResetTraining,
}: HudOverlayProps) {
  const [dockOpen, setDockOpen] = useState(true);
  const [checklistOpen, setChecklistOpen] = useState(true);
  const isNovice = hud.flightMode === FlightMode.Novice;
  const doneCount = hud.trainingSteps.filter((s) => s.done).length;

  const shieldPct = Math.max(0, Math.min(100, (hud.shield / hud.maxShield) * 100));
  const energyPct = Math.max(0, Math.min(100, (hud.energy / hud.maxEnergy) * 100));
  const boostPct = Math.max(0, Math.min(100, hud.boostCharge * 100));

  const pickupTint =
    hud.pickupFlash === 'shield'
      ? 'rgba(52, 211, 153, 0.22)'
      : hud.pickupFlash === 'energy'
        ? 'rgba(34, 211, 238, 0.22)'
        : hud.pickupFlash === 'missile'
          ? 'rgba(245, 158, 11, 0.22)'
          : 'transparent';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
      {/* Damage & Pickup Screen Vignette Feedback */}
      {hud.damageFlash > 0.01 && (
        <div
          className="absolute inset-0"
          style={{
            background: `radial-gradient(circle at center, transparent 48%, rgba(239, 68, 68, ${(
              hud.damageFlash * 0.55
            ).toFixed(3)}) 100%)`,
          }}
        />
      )}
      {hud.pickupFlashAlpha > 0.01 && (
        <div
          className="absolute inset-0"
          style={{
            opacity: hud.pickupFlashAlpha,
            background: `radial-gradient(circle at center, transparent 60%, ${pickupTint} 100%)`,
          }}
        />
      )}

      {/* Off-screen / On-screen 3D Objective Chevrons (Reactors & Extraction Gate) */}
      {hud.targets.map((t) => {
        const isGate = t.kind === 'gate';
        const color = isGate ? '#34d399' : '#f59e0b';
        return (
          <div
            key={t.id}
            className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
            style={{
              left: `${(t.screenX * 100).toFixed(2)}%`,
              top: `${(t.screenY * 100).toFixed(2)}%`,
            }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
              {t.onScreen ? (
                <path
                  d="M12 2 L22 12 L12 22 L2 12 Z"
                  fill="none"
                  stroke={color}
                  strokeWidth={isGate ? 2.2 : 1.5}
                  opacity={isGate ? 0.95 : 0.78}
                />
              ) : (
                <path
                  d="M12 3 L20 12 L12 21 L4 12 Z"
                  fill={color}
                  fillOpacity="0.24"
                  stroke={color}
                  strokeWidth="1.6"
                />
              )}
            </svg>
            <span
              className="font-display text-[11px] font-semibold tracking-wider whitespace-nowrap mt-0.5 tabular-nums"
              style={{
                color,
                textShadow: '0 1px 4px rgba(0,0,0,0.9)',
              }}
            >
              {isGate ? 'Gate' : t.label} {t.distance}m
            </span>
            {t.onScreen && typeof t.hpRatio === 'number' && (
              <div className="w-11 h-1 bg-black/65 mt-0.5 overflow-hidden">
                <div
                  className="h-full"
                  style={{
                    width: `${Math.max(0, Math.min(100, t.hpRatio * 100))}%`,
                    backgroundColor: color,
                  }}
                />
              </div>
            )}
          </div>
        );
      })}

      {/* Center Minimal Cockpit Reticle + 6DoF Attitude Horizon */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">
          {/* Subtle rotating roll horizon ticks */}
          <g transform={`rotate(${(-hud.rollDeg).toFixed(1)} 75 75)`} opacity="0.45">
            <line x1="22" y1="75" x2="42" y2="75" stroke="#94a3b8" strokeWidth="1" />
            <line x1="108" y1="75" x2="128" y2="75" stroke="#94a3b8" strokeWidth="1" />
            <line x1="75" y1="26" x2="75" y2="34" stroke="#94a3b8" strokeWidth="1" />
          </g>

          {/* Outer missile lock ring */}
          {hud.lockOnTarget && (
            <circle
              cx="75"
              cy="75"
              r="24"
              fill="none"
              stroke="#f59e0b"
              strokeWidth="1.4"
              strokeDasharray="6 4"
            />
          )}

          {/* Crisp central crosshair brackets */}
          <path d="M59 75 L67 75 M83 75 L91 75 M75 59 L75 67 M75 83 L75 91" stroke="#e2e8f0" strokeWidth="1.5" strokeLinecap="round" opacity="0.9" />
          <circle cx="75" cy="75" r="2" fill={hud.lockOnTarget ? '#f59e0b' : '#22d3ee'} />

          {/* Hit marker X flash */}
          {hud.hitMarker > 0.05 && (
            <g stroke="#67e8f9" strokeWidth="2.2" opacity={hud.hitMarker}>
              <line x1="63" y1="63" x2="70" y2="70" />
              <line x1="87" y1="63" x2="80" y2="70" />
              <line x1="63" y1="87" x2="70" y2="80" />
              <line x1="87" y1="87" x2="80" y2="80" />
            </g>
          )}
        </svg>

        {hud.targetInfo && (
          <div className="absolute left-1/2 top-full -translate-x-1/2 -mt-6 flex flex-col items-center">
            <span
              className="font-display text-[11px] font-semibold text-slate-100 whitespace-nowrap tabular-nums"
              style={{ textShadow: '0 1px 4px rgba(0,0,0,0.9)' }}
            >
              {hud.targetInfo.label} · {hud.targetInfo.hp}/{hud.targetInfo.maxHp}
            </span>
            <div className="w-28 h-1.5 bg-black/70 border border-white/15 mt-0.5 overflow-hidden">
              <div
                className="h-full transition-[width] duration-75"
                style={{
                  width: `${Math.max(0, Math.min(100, (hud.targetInfo.hp / hud.targetInfo.maxHp) * 100))}%`,
                  backgroundColor: '#f59e0b',
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Transient Centered Event Notice */}
      {hud.noticeAlpha > 0.05 && (
        <div
          className="absolute top-16 left-1/2 -translate-x-1/2 px-5 py-2 text-center font-display text-sm font-semibold tracking-wide text-slate-100 whitespace-nowrap"
          style={{
            opacity: hud.noticeAlpha,
            background: 'rgba(9, 14, 22, 0.72)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
          }}
        >
          {hud.noticeText}
        </div>
      )}

      {/* Top-Left: Objective Progress & Score (Zero-pill unboxed typography) */}
      <div className="absolute left-5 top-4 flex flex-col items-start gap-2">
        <div
          className="px-4 py-2.5"
          style={{
            background: 'rgba(9, 14, 22, 0.74)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
          }}
        >
          <div className="flex items-baseline gap-4 font-display">
            {isNovice && (
              <>
                <span className="text-xs font-semibold text-cyan-300 whitespace-nowrap">
                  Novice
                </span>
                <span className="text-slate-600" aria-hidden="true">·</span>
              </>
            )}
            <div className="flex items-baseline gap-1.5">
              <span className="text-[11px] font-medium text-slate-400">Sector</span>
              <span className="text-lg font-bold text-slate-100 tabular-nums">{hud.sector}</span>
              <span className="text-xs font-medium text-slate-400 whitespace-nowrap ml-0.5">
                {hud.sectorName}
              </span>
            </div>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[11px] font-medium text-slate-400">Cores</span>
              <span
                className={`text-lg font-bold tabular-nums ${
                  hud.gateOpen ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {hud.coresDestroyed}/{hud.coresTotal}
              </span>
            </div>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[11px] font-medium text-slate-400">Score</span>
              <span className="text-lg font-bold text-slate-100 tabular-nums">
                {hud.score.toLocaleString()}
              </span>
            </div>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-sm font-semibold text-slate-300 tabular-nums">
              {formatTime(hud.elapsedTime)}
            </span>
          </div>
          {hud.gateOpen && (
            <div className="text-xs font-medium text-emerald-400 mt-1">
              Fly through the central Extraction Gate
            </div>
          )}
          {isNovice && hud.autoLeveling && (
            <div className="text-[11px] text-cyan-300 mt-1">
              Auto-leveling horizon
            </div>
          )}
        </div>

        {/* Collapsible Novice Mode Controls Practice Checklist */}
        {isNovice && hud.trainingSteps.length > 0 && (
          <div
            className="pointer-events-auto w-64"
            style={{
              background: 'rgba(9, 14, 22, 0.78)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
            }}
          >
            <button
              type="button"
              onClick={() => setChecklistOpen((v) => !v)}
              className="w-full flex items-center justify-between px-3.5 py-2 text-xs text-slate-200 hover:text-white transition-colors"
            >
              <span className="font-display font-semibold whitespace-nowrap">
                Controls Practice{' '}
                <span className="text-cyan-300 tabular-nums">
                  {doneCount}/{hud.trainingSteps.length}
                </span>
              </span>
              {checklistOpen ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>

            {checklistOpen && (
              <div className="px-3.5 pb-3 pt-1 border-t border-white/10 space-y-1.5">
                {hud.trainingSteps.map((step) => (
                  <div
                    key={step.id}
                    className={`flex items-center justify-between gap-2 text-[11px] ${
                      step.done ? 'text-emerald-300' : 'text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-3.5 h-3.5 flex items-center justify-center shrink-0 border ${
                          step.done
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                            : 'border-white/25'
                        }`}
                      >
                        {step.done && <Check className="w-2.5 h-2.5" />}
                      </span>
                      <span className={`truncate ${step.done ? 'line-through opacity-75' : ''}`}>
                        {step.label}
                      </span>
                    </div>
                    <span className="font-display text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                      {step.keys}
                    </span>
                  </div>
                ))}

                <div className="pt-2 mt-1.5 border-t border-white/10 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSwitchMode(FlightMode.Standard)}
                    className={`flex-1 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      hud.trainingComplete
                        ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                        : 'bg-white/10 text-slate-200 hover:bg-white/15'
                    }`}
                  >
                    Switch to Standard
                  </button>
                  <button
                    type="button"
                    onClick={onResetTraining}
                    title="Reset practice checklist"
                    aria-label="Reset practice checklist"
                    className="p-1.5 text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Top-Right: Compact 3D Nose-Up Radar Sphere */}
      <div
        className="absolute right-5 top-4 p-2.5 flex flex-col items-center"
        style={{
          background: 'rgba(9, 14, 22, 0.74)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
        }}
      >
        <svg width="112" height="112" viewBox="-60 -60 120 120" aria-label="Tactical Radar">
          <circle cx="0" cy="0" r="54" fill="rgba(12, 20, 32, 0.75)" stroke="rgba(148, 163, 184, 0.25)" strokeWidth="1" />
          <circle cx="0" cy="0" r="28" fill="none" stroke="rgba(148, 163, 184, 0.14)" strokeWidth="1" />
          <line x1="-54" y1="0" x2="54" y2="0" stroke="rgba(148, 163, 184, 0.12)" strokeWidth="1" />
          <line x1="0" y1="-54" x2="0" y2="54" stroke="rgba(148, 163, 184, 0.12)" strokeWidth="1" />

          {/* Blips with vertical elevation stalks (classic Descent 3D awareness) */}
          {hud.radarBlips.map((b, i) => {
            const bx = b.x * 48;
            const bz = b.z * 48;
            const elevY = bz - b.y * 12;
            const color =
              b.kind === 'core'
                ? '#f59e0b'
                : b.kind === 'gate'
                  ? '#34d399'
                  : b.kind === 'enemy'
                    ? '#ef4444'
                    : '#22d3ee';
            return (
              <g key={i}>
                {Math.abs(b.y) > 0.08 && (
                  <line
                    x1={bx}
                    y1={bz}
                    x2={bx}
                    y2={elevY}
                    stroke={color}
                    strokeWidth="0.9"
                    opacity="0.45"
                  />
                )}
                {b.kind === 'core' ? (
                  <polygon
                    points={`${bx},${elevY - 4} ${bx + 4},${elevY} ${bx},${elevY + 4} ${bx - 4},${elevY}`}
                    fill={color}
                  />
                ) : b.kind === 'gate' ? (
                  <circle cx={bx} cy={elevY} r="4.5" fill="none" stroke={color} strokeWidth="1.8" />
                ) : (
                  <circle cx={bx} cy={elevY} r={b.kind === 'enemy' ? 2.5 : 1.9} fill={color} />
                )}
              </g>
            );
          })}

          {/* Forward player nose chevron */}
          <polygon points="0,-5 3.5,3 0,1 -3.5,3" fill="#e2e8f0" />
        </svg>
        <div className="flex items-center gap-2 font-display text-[11px] text-slate-400 mt-1 tabular-nums">
          <span>Hdg {Math.round(hud.headingDeg).toString().padStart(3, '0')}°</span>
          <span aria-hidden="true">·</span>
          <span>Spd {hud.speed}</span>
        </div>
      </div>

      {/* Bottom-Left: Shield, Energy & Afterburner Gauges */}
      <div
        className="absolute left-5 bottom-5 px-4 py-3 w-64"
        style={{
          background: 'rgba(9, 14, 22, 0.78)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
        }}
      >
        <div className="flex justify-between items-baseline text-xs mb-1">
          <span className={hud.hullWarning ? 'text-red-400 font-semibold' : 'text-slate-300'}>
            {hud.hullWarning ? 'Shield Critical' : 'Shield'}
          </span>
          <span className="font-display font-bold text-slate-100 tabular-nums">{hud.shield}%</span>
        </div>
        <div className="h-2 bg-white/10 overflow-hidden mb-2.5">
          <div
            className="h-full transition-[width] duration-75"
            style={{
              width: `${shieldPct}%`,
              backgroundColor: hud.hullWarning ? '#ef4444' : '#34d399',
            }}
          />
        </div>

        <div className="flex justify-between items-baseline text-xs mb-1">
          <span className="text-slate-300">Energy</span>
          <span className="font-display font-bold text-cyan-300 tabular-nums">{hud.energy}%</span>
        </div>
        <div className="h-1.5 bg-white/10 overflow-hidden mb-2.5">
          <div
            className="h-full transition-[width] duration-75"
            style={{ width: `${energyPct}%`, backgroundColor: '#22d3ee' }}
          />
        </div>

        <div className="flex justify-between items-baseline text-xs mb-1">
          <span className="text-slate-400">Afterburner</span>
          <span className="font-display font-semibold text-amber-300 tabular-nums">
            {hud.boosting ? 'Active' : `${Math.round(boostPct)}%`}
          </span>
        </div>
        <div className="h-1 bg-white/10 overflow-hidden">
          <div
            className="h-full transition-[width] duration-75"
            style={{ width: `${boostPct}%`, backgroundColor: '#f59e0b' }}
          />
        </div>
      </div>

      {/* Bottom-Right: Ordnance Counter */}
      <div
        className="absolute right-5 bottom-5 px-4 py-3 text-right"
        style={{
          background: 'rgba(9, 14, 22, 0.78)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
        }}
      >
        <div className="text-[11px] font-medium text-slate-400">Homing Missiles</div>
        <div className="font-display text-2xl font-bold text-amber-400 tabular-nums leading-tight">
          {hud.missiles}
        </div>
        <div className="text-[11px] text-slate-400 mt-0.5 whitespace-nowrap">
          {hud.lockOnTarget ? 'Target Locked' : 'LMB Laser · RMB Missile'}
        </div>
      </div>

      {/* Unified Collapsible Bottom Control Dock (Cinema / Zen toggle) */}
      <div className="pointer-events-auto fixed bottom-5 left-1/2 -translate-x-1/2 flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="flex items-center gap-1 px-3 py-1 text-[11px] font-medium text-slate-300 hover:text-white transition-colors"
          style={{
            background: 'rgba(9, 14, 22, 0.78)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            borderBottom: dockOpen ? 'none' : '1px solid rgba(255, 255, 255, 0.12)',
          }}
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          <span className="whitespace-nowrap">{dockOpen ? 'Hide Controls' : 'Show Controls'}</span>
        </button>

        {dockOpen && (
          <div
            className="flex items-center gap-3 px-4 py-2 text-xs text-slate-300 max-w-[92vw]"
            style={{
              background: 'rgba(9, 14, 22, 0.82)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
            }}
          >
            {!hud.pointerLocked && (
              <button
                type="button"
                onClick={onRequestLock}
                className="px-2.5 py-1 text-[11px] font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
              >
                Lock Mouse
              </button>
            )}
            <span className="hidden lg:inline text-[11px] text-slate-400 whitespace-nowrap">
              WASD Move · Space/C Vertical · Q/E Roll · Shift Boost · X Level
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onAutoLevel}
                title="Auto-level horizon (X)"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="Level horizon"
              >
                <Compass className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onToggleHeadlight}
                title="Toggle headlight (H)"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="Toggle headlight"
              >
                {hud.headlightOn ? (
                  <Lightbulb className="w-4 h-4 text-amber-300" />
                ) : (
                  <LightbulbOff className="w-4 h-4 text-slate-500" />
                )}
              </button>
              <button
                type="button"
                onClick={onToggleMute}
                title="Toggle audio"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="Toggle audio"
              >
                {muted ? <VolumeX className="w-4 h-4 text-slate-500" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onPause}
                title="Pause (Esc)"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="Pause"
              >
                <Pause className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
