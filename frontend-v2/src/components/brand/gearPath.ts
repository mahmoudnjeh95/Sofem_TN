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
