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

/** Non-WebGL fallback — the same character as a DOM orb: glossy gradient
    head with a dark visor, blinking/looking eyes, state-driven mouth,
    halo rings and a wandering drift. State paces every animation. */
export function DomFallbackOrb({ state }: { state: CoreState }) {
  const emissive = CORE_EMISSIVE[state];
  return (
    <div className="core-fallback" data-state={state} role="img" aria-label={`VICTUS AI companion (${CORE_LABELS[state]})`}>
      <div className="core-fallback__wander">
        <div className="core-fallback__halo" style={{ background: `radial-gradient(circle, ${emissive}33, transparent 68%)` }} />
        <div className="core-fallback__orbit" aria-hidden />
        <div className="core-fallback__orbit core-fallback__orbit--2" aria-hidden />
        <div className="core-fallback__orb" style={{
          background: `radial-gradient(circle at 35% 28%, rgba(255,255,255,0.85), transparent 42%), linear-gradient(160deg, #7dd3fc 0%, #6366f1 48%, #4c1d95 100%)`,
          boxShadow: `0 0 70px ${emissive}66, inset 0 0 44px rgba(255,255,255,0.25), inset -14px -18px 34px rgba(20,10,60,0.45)`,
          borderColor: `${emissive}aa`,
        }}>
          <span className="fallback-antenna" aria-hidden><i /></span>
          <span className="fallback-star" aria-hidden>✦</span>
          <span className="fallback-visor" aria-hidden>
            <span className="fallback-eye fallback-eye--l" />
            <span className="fallback-eye fallback-eye--r" />
            <span className="fallback-mouth" />
            <span className="fallback-cheek fallback-cheek--l" />
            <span className="fallback-cheek fallback-cheek--r" />
          </span>
        </div>
        <span className="fallback-hand fallback-hand--l" aria-hidden />
        <span className="fallback-hand fallback-hand--r" aria-hidden />
        <span className="fallback-satellite" aria-hidden />
      </div>
      <span className="visually-hidden">{CORE_LABELS[state]}</span>
    </div>
  );
}
