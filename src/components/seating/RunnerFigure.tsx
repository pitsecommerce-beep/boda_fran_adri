import { useEffect, useRef } from 'react'

export interface Runner {
  key: string
  /** Occupant key (guest id or host#index) whose seat stays hidden until arrival */
  occupantKey: string
  label: string
  color: string
  companion: boolean
  from: { x: number; y: number }
  to: { x: number; y: number }
  delay: number
}

const SPEED = 420 // canvas px per second

function runnerDuration(r: Pick<Runner, 'from' | 'to'>) {
  const d = Math.hypot(r.to.x - r.from.x, r.to.y - r.from.y)
  return Math.max(700, Math.min(2000, (d / SPEED) * 1000))
}

/** A little person that walks along a gentle curve to its seat, then sits. */
export default function RunnerFigure({ runner, onDone }: { runner: Runner; onDone: (r: Runner) => void }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const { from, to } = runner
    const dx = to.x - from.x
    const dy = to.y - from.y
    const len = Math.hypot(dx, dy) || 1
    // Curve control point, perpendicular to the path
    const bend = Math.min(120, len * 0.25) * (runner.key.length % 2 ? 1 : -1)
    const cx = (from.x + to.x) / 2 + (-dy / len) * bend
    const cy = (from.y + to.y) / 2 + (dx / len) * bend
    const at = (t: number) => ({
      x: (1 - t) ** 2 * from.x + 2 * (1 - t) * t * cx + t ** 2 * to.x,
      y: (1 - t) ** 2 * from.y + 2 * (1 - t) * t * cy + t ** 2 * to.y,
    })
    const STEPS = 12
    const frames: Keyframe[] = [
      { transform: `translate(${from.x}px, ${from.y}px) scale(0.2)`, opacity: 0, offset: 0 },
    ]
    for (let i = 0; i <= STEPS; i++) {
      const p = at(i / STEPS)
      frames.push({ transform: `translate(${p.x}px, ${p.y}px) scale(1)`, opacity: 1, offset: 0.08 + 0.8 * (i / STEPS) })
    }
    frames.push({ transform: `translate(${to.x}px, ${to.y + 4}px) scale(0.55)`, opacity: 0, offset: 1 })

    const anim = el.animate(frames, {
      duration: runnerDuration(runner),
      delay: runner.delay,
      easing: 'cubic-bezier(.45,.05,.55,.95)',
      fill: 'both',
    })
    anim.onfinish = () => onDone(runner)
    return () => anim.cancel()
  }, [runner, onDone])

  const facingLeft = runner.to.x < runner.from.x
  const c = runner.color
  return (
    <div ref={ref} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', zIndex: 60, opacity: 0 }}>
      <div style={{ position: 'absolute', left: 0, top: 0, transform: 'translate(-50%, -100%)' }}>
        {!runner.companion && (
          <div className="font-sans" style={{
            position: 'absolute', bottom: 58, left: '50%', transform: 'translateX(-50%)',
            background: 'white', color: 'var(--color-dark)', fontSize: 10, fontWeight: 600,
            padding: '2px 7px', borderRadius: 999, whiteSpace: 'nowrap',
            boxShadow: '0 2px 6px rgba(44,32,18,0.18)', border: `1px solid ${c}`,
          }}>
            {runner.label}
          </div>
        )}
        <svg width="40" height="58" viewBox="0 0 40 58" style={{ overflow: 'visible', transform: `scaleX(${facingLeft ? -1 : 1})` }}>
          <ellipse cx="20" cy="56" rx="11" ry="3" fill="rgba(44,32,18,0.18)" className="walker-shadow" />
          <g className="walker-body">
            {/* back leg */}
            <g className="walker-leg-b">
              <path d="M19 33 L19 43" stroke={shade(c)} strokeWidth="4.2" strokeLinecap="round" />
              <g className="walker-shin-b"><path d="M19 43 L19 52 L22.5 52" stroke={shade(c)} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" /></g>
            </g>
            {/* back arm */}
            <g className="walker-arm-b"><path d="M20 20 L20 31" stroke={shade(c)} strokeWidth="3.6" strokeLinecap="round" /></g>
            {/* torso */}
            <rect x="14" y="17" width="12" height="18" rx="5.5" fill={c} />
            {/* head */}
            <circle cx="20.5" cy="10" r="6.5" fill="#F3D9C2" stroke={shade(c)} strokeWidth="0.8" />
            <path d="M14.3 9 Q15.5 2.8 21 3.2 Q26.5 3.6 26.8 8.6 Q23 6.4 14.3 9 Z" fill="#5B4330" />
            <circle cx="23.2" cy="10.4" r="0.9" fill="#2C2012" />
            {/* front leg */}
            <g className="walker-leg-a">
              <path d="M20 33 L20 43" stroke={c} strokeWidth="4.2" strokeLinecap="round" />
              <g className="walker-shin-a"><path d="M20 43 L20 52 L23.5 52" stroke={c} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" /></g>
            </g>
            {/* front arm */}
            <g className="walker-arm-a"><path d="M20 20 L20 31" stroke={c} strokeWidth="3.6" strokeLinecap="round" /></g>
          </g>
        </svg>
      </div>
    </div>
  )
}

/** Slightly darker version of a hex color for the far limbs. */
function shade(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16)
  const f = (v: number) => Math.max(0, Math.round(v * 0.72))
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`
}
