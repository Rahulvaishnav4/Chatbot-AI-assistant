import type { CoreState } from '../types';

export const CORE_LABELS: Record<CoreState, string> = {
  idle: 'Idle — calm',
  listening: 'Listening',
  thinking: 'Thinking',
  responding: 'Responding',
  error: 'Error',
};

export const CORE_EMISSIVE: Record<CoreState, string> = {
  idle: '#60a5fa',
  listening: '#93c5fd',
  thinking: '#a78bfa',
  responding: '#7dd3fc',
  error: '#fb7185',
};

/** Non-WebGL fallback — glossy gradient orb with a white star sparkle and
    halo rings, matching the 3D orb. State paces the breathing animation. */
export function DomFallbackOrb({ state }: { state: CoreState }) {
  const emissive = CORE_EMISSIVE[state];
  return (
    <div className="core-fallback" data-state={state} role="img" aria-label={`VICTUS orb (${CORE_LABELS[state]})`}>
      <div className="core-fallback__halo" style={{ background: `radial-gradient(circle, ${emissive}33, transparent 68%)` }} />
      <div className="core-fallback__orbit" aria-hidden />
      <div className="core-fallback__orbit core-fallback__orbit--2" aria-hidden />
      <div className="core-fallback__orb" style={{
        background: `radial-gradient(circle at 35% 28%, rgba(255,255,255,0.85), transparent 42%), linear-gradient(160deg, #7dd3fc 0%, #6366f1 48%, #4c1d95 100%)`,
        boxShadow: `0 0 70px ${emissive}66, inset 0 0 44px rgba(255,255,255,0.25), inset -14px -18px 34px rgba(20,10,60,0.45)`,
        borderColor: `${emissive}aa`,
      }}>
        <svg className="fallback-star" viewBox="0 0 100 100" aria-hidden="true">
          <path d="M50 4 L58 38 L92 46 L60 55 L66 90 L50 62 L34 90 L40 55 L8 46 L42 38 Z" fill="#ffffff" opacity="0.95" />
        </svg>
      </div>
      <span className="visually-hidden">{CORE_LABELS[state]}</span>
    </div>
  );
}
