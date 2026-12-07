// Gear drawn from the SOFEM logo motif (a toothed wheel). Pure SVG, no image request.

/** SVG path of a gear centred on (0,0): `teeth` trapezoid teeth between radii `inner` and `outer`. */
export function gearPath(teeth: number, outer: number, inner: number, hole: number): string {
  const step = (Math.PI * 2) / teeth
  const pts: string[] = []
  for (let i = 0; i < teeth; i++) {
    const a = i * step
    // root → tooth flank → tooth top → flank → root (top narrower than root)
    const seq: [number, number][] = [
      [a, inner],
      [a + step * 0.18, outer],
      [a + step * 0.5, outer],
      [a + step * 0.68, inner],
    ]
    for (const [ang, r] of seq) pts.push(`${(Math.cos(ang) * r).toFixed(2)} ${(Math.sin(ang) * r).toFixed(2)}`)
  }
  const ring = `M${pts.join('L')}Z`
  // Centre hole as a second sub-path drawn the other way (evenodd fill keeps it empty).
  const h = `M${hole} 0A${hole} ${hole} 0 1 0 ${-hole} 0A${hole} ${hole} 0 1 0 ${hole} 0Z`
  return `${ring}${h}`
}

type GearProps = {
  size: number
  teeth?: number
  className?: string
  /** seconds per turn; negative turns anticlockwise. 0 = still. */
  speed?: number
  style?: React.CSSProperties
}

export function Gear({ size, teeth = 12, className = '', speed = 24, style }: GearProps) {
  const r = 50
  const d = gearPath(teeth, r, r * 0.8, r * 0.28)
  const anim = speed === 0 ? undefined : `gear-spin ${Math.abs(speed)}s linear infinite${speed < 0 ? ' reverse' : ''}`
  return (
    <svg aria-hidden width={size} height={size} viewBox="-52 -52 104 104" className={className} style={{ animation: anim, ...style }}>
      <path d={d} fillRule="evenodd" fill="currentColor" />
      <circle r={r * 0.62} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={1.5} />
    </svg>
  )
}

/** Interlocking gears + blueprint grid used behind the welcome and sign-in screens. */
export function IndustrialBackdrop({ className = '' }: { className?: string }) {
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <div className="blueprint-grid absolute inset-0" />
      <Gear size={420} teeth={18} speed={60} className="absolute -top-28 -right-28 text-white/[0.05]" />
      <Gear size={220} teeth={12} speed={-32} className="absolute top-[13rem] right-[14rem] text-brand/20" />
      <Gear size={300} teeth={14} speed={-44} className="absolute -bottom-24 -left-20 text-white/[0.06]" />
      <Gear size={140} teeth={10} speed={20} className="absolute bottom-[9.5rem] left-[11.5rem] text-accent/25" />
      <div className="spark absolute top-1/3 left-1/4" />
      <div className="spark absolute top-2/3 left-2/3" style={{ animationDelay: '1.3s' }} />
      <div className="spark absolute top-1/4 left-3/4" style={{ animationDelay: '2.6s' }} />
    </div>
  )
}
