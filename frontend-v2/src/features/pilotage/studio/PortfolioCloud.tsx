import { useMemo, useState } from 'react'
import { Html } from '@react-three/drei'
import { useT } from '../../../i18n'
import { num, useFmt } from '../analytics/chartKit'
import { Scene3D } from './Scene3D'
import { clientRisk, type Client } from './studioLogic'

const SIZE = 8
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** green → amber → red */
const riskColor = (r: number) => `hsl(${Math.round(lerp(145, 5, r))}, 70%, ${Math.round(lerp(42, 52, r))}%)`

/** Clients as bubbles: x = days to pay, y = margin %, z = revenue; size = money still owed; colour = payment risk. */
export default function PortfolioCloud({ clients }: { clients: Client[] }) {
  const { t } = useT()
  const f = useFmt()
  const [hover, setHover] = useState<number | null>(null)
  const pts = useMemo(() => {
    const maxDelay = Math.max(60, ...clients.map((c) => num(c.avg_delay_days)))
    const margins = clients.map((c) => num(c.margin_pct))
    const minM = Math.min(0, ...margins), maxM = Math.max(10, ...margins)
    const maxRev = Math.max(1, ...clients.map((c) => num(c.revenue)))
    const maxOwed = Math.max(1, ...clients.map((c) => num(c.outstanding)))
    return clients.map((c) => ({
      c, risk: clientRisk(c),
      pos: [(num(c.avg_delay_days) / maxDelay) * SIZE, ((num(c.margin_pct) - minM) / (maxM - minM)) * SIZE * 0.8, (num(c.revenue) / maxRev) * SIZE] as [number, number, number],
      r: 0.22 + 0.5 * Math.sqrt(num(c.outstanding) / maxOwed),
    })).map((p) => ({ ...p, pos: [p.pos[0] - SIZE / 2, p.pos[1], p.pos[2] - SIZE / 2] as [number, number, number] }))
  }, [clients])
  const h = hover != null ? pts[hover]?.c : null

  return (
    <div>
      <Scene3D label={t('studio.cloud.title')} name="studio-portefeuille-clients">
        <gridHelper args={[SIZE, 8, '#8a8f98', '#8a8f98']} position={[0, 0, 0]} />
        <Html position={[SIZE / 2, 0, SIZE / 2 + 0.6]} center style={{ pointerEvents: 'none' }}><span className="whitespace-nowrap rounded bg-surface/80 px-1 text-sm">{t('studio.cloud.x')} →</span></Html>
        <Html position={[-SIZE / 2 - 0.6, SIZE * 0.8, -SIZE / 2]} center style={{ pointerEvents: 'none' }}><span className="whitespace-nowrap rounded bg-surface/80 px-1 text-sm">{t('studio.cloud.y')} ↑</span></Html>
        <Html position={[-SIZE / 2, 0, -SIZE / 2 - 0.6]} center style={{ pointerEvents: 'none' }}><span className="whitespace-nowrap rounded bg-surface/80 px-1 text-sm">{t('studio.cloud.z')} →</span></Html>
        {pts.map((p, i) => (
          <group key={p.c.id} position={p.pos}>
            <mesh onPointerOver={(e) => { e.stopPropagation(); setHover(i) }} onPointerOut={() => setHover((v) => (v === i ? null : v))} scale={hover === i ? 1.25 : 1}>
              <sphereGeometry args={[p.r, 32, 24]} />
              <meshStandardMaterial color={riskColor(p.risk)} roughness={0.35} metalness={0.15} />
            </mesh>
            <mesh position={[0, -p.pos[1] / 2, 0]}>
              <cylinderGeometry args={[0.012, 0.012, p.pos[1], 6]} />
              <meshBasicMaterial color="#8a8f98" transparent opacity={0.45} />
            </mesh>
          </group>
        ))}
      </Scene3D>
      <ul className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-16 rounded-sm" style={{ background: `linear-gradient(90deg, ${riskColor(0)}, ${riskColor(0.5)}, ${riskColor(1)})` }} />{t('studio.cloud.risk')}</li>
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-2 rounded-full bg-muted" /><span aria-hidden className="inline-block size-4 rounded-full bg-muted" />{t('studio.cloud.size')}</li>
        <li>{t('studio.cloud.axes')}</li>
      </ul>
      <p aria-live="polite" className="mt-1 min-h-6 text-sm">
        {h ? t('studio.cloud.hover', { name: h.nom, revenue: f.m(h.revenue), margin: h.margin_pct == null ? '—' : f.pct(h.margin_pct), days: h.avg_delay_days == null ? '—' : f.n(h.avg_delay_days, 0), owed: f.m(h.outstanding) }) : t('studio.cloud.legend')}
      </p>
    </div>
  )
}
