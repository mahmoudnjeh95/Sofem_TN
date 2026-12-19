import { useMemo, useState } from 'react'
import { useT } from '../../../i18n'
import { num, useFmt } from '../analytics/chartKit'
import { DetailPanel } from './DetailPanel'
import { Scene3D } from './Scene3D'
import { clientRisk, type Client } from './studioLogic'

const SIZE = 8
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** green → amber → red */
const riskColor = (r: number) => `hsl(${Math.round(lerp(145, 5, r))}, 70%, ${Math.round(lerp(42, 52, r))}%)`

/** Clients as bubbles: x = days to pay, y = margin %, z = revenue; size = money still owed; colour = payment risk. Click a bubble to see what it is. */
export default function PortfolioCloud({ clients }: { clients: Client[] }) {
  const { t } = useT()
  const f = useFmt()
  const [hover, setHover] = useState<number | null>(null)
  const [sel, setSel] = useState<number | null>(null)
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
  const s = sel != null ? pts[sel] : null
  const riskWord = (r: number) => t(r < 0.34 ? 'studio.risk.low' : r < 0.67 ? 'studio.risk.mid' : 'studio.risk.high')

  return (
    <div>
      <Scene3D label={t('studio.cloud.title')} name="studio-portefeuille-clients" onMiss={() => setSel(null)} still={sel != null} overlay={
        <>
          <span className="pointer-events-none absolute bottom-2 start-1/2 -translate-x-1/2 rounded bg-surface/80 px-1.5 text-sm font-semibold">{t('studio.cloud.x')} →</span>
          <span className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 -rotate-90 rounded bg-surface/80 px-1.5 text-sm font-semibold">{t('studio.cloud.y')} →</span>
          <span className="pointer-events-none absolute bottom-2 start-2 rounded bg-surface/80 px-1.5 text-sm font-semibold">↗ {t('studio.cloud.z')}</span>
        </>}>
        <gridHelper args={[SIZE, 8, '#8a8f98', '#8a8f98']} position={[0, 0, 0]} />
        {pts.map((p, i) => (
          <group key={p.c.id} position={p.pos}>
            <mesh onClick={(e) => { e.stopPropagation(); setSel(i) }}
              onPointerOver={(e) => { e.stopPropagation(); setHover(i); document.body.style.cursor = 'pointer' }}
              onPointerOut={() => { setHover((v) => (v === i ? null : v)); document.body.style.cursor = '' }}
              scale={sel === i ? 1.4 : hover === i ? 1.25 : 1}>
              <sphereGeometry args={[p.r, 32, 24]} />
              <meshStandardMaterial color={riskColor(p.risk)} roughness={0.35} metalness={0.15} emissive={sel === i ? '#ffffff' : '#000000'} emissiveIntensity={sel === i ? 0.35 : 0} />
            </mesh>
            {sel === i && <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[p.r * 1.7, 0.03, 8, 48]} /><meshBasicMaterial color="#ffffff" /></mesh>}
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
      {s && (
        <DetailPanel
          title={s.c.nom}
          rows={[
            [t('studio.cloud.z'), f.m(s.c.revenue)],
            [t('studio.cloud.y'), s.c.margin_pct == null ? '—' : f.pct(s.c.margin_pct)],
            [t('studio.cloud.x'), s.c.avg_delay_days == null ? '—' : t('common.days', { n: f.n(s.c.avg_delay_days, 0) })],
            [t('studio.col.owed'), f.m(s.c.outstanding)],
            [t('studio.col.overdue'), f.m(s.c.overdue)],
            [t('studio.detail.risk'), riskWord(s.risk)],
          ]}
          explains={t('studio.cloud.explain', { name: s.c.nom })}
          links={[{ to: `/sales/receivables?client=${s.c.id}`, label: t('studio.detail.openReceivables') }, { to: '/sales/customers', label: t('studio.detail.openCustomers') }]}
          onClose={() => setSel(null)}
        />
      )}
      <details className="mt-3">
        <summary className="cursor-pointer text-sm text-accent">{t('studio.cloud.pick')}</summary>
        <ul className="mt-2 flex flex-wrap gap-2">{clients.map((c, i) => <li key={c.id}><button type="button" aria-pressed={sel === i} onClick={() => setSel(i)} className={`rounded-full border px-3 py-1 text-sm ${sel === i ? 'border-accent text-accent' : 'border-line'}`}>{c.nom}</button></li>)}</ul>
      </details>
    </div>
  )
}
