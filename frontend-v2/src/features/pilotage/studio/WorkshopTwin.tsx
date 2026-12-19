import { useMemo, useState } from 'react'
import { useT } from '../../../i18n'
import { num } from '../analytics/chartKit'
import { DetailPanel } from './DetailPanel'
import { Scene3D } from './Scene3D'
import { machineTone, TONE_COLOR, type Machine, type MachineTone } from './studioLogic'

/** The machine park laid out on a floor: height = operations completed in 30 days, colour = state. */
export default function WorkshopTwin({ machines }: { machines: Machine[] }) {
  const { t } = useT()
  const [hover, setHover] = useState<number | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const layout = useMemo(() => {
    const cols = Math.max(1, Math.ceil(Math.sqrt(machines.length)))
    const maxOps = Math.max(1, ...machines.map((m) => num(m.ops_30d)))
    const gap = 2.2
    return machines.map((m, i) => ({ m, tone: machineTone(m), h: 0.4 + 3.2 * (num(m.ops_30d) / maxOps),
      x: (i % cols - (cols - 1) / 2) * gap, z: (Math.floor(i / cols) - (Math.ceil(machines.length / cols) - 1) / 2) * gap }))
  }, [machines])
  const span = Math.max(8, Math.ceil(Math.sqrt(machines.length)) * 2.4)
  const h = hover != null ? layout[hover] : null
  const s = sel != null ? layout[sel] : null
  return (
    <div>
      <Scene3D label={t('studio.twin.title')} name="studio-atelier-3d" camera={[span * 0.9, span * 0.8, span * 1.1]} onMiss={() => setSel(null)} still={sel != null}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}><planeGeometry args={[span + 2, span + 2]} /><meshStandardMaterial color="#8a8f98" transparent opacity={0.18} /></mesh>
        <gridHelper args={[span + 2, Math.round(span + 2), '#8a8f98', '#8a8f98']} />
        {layout.map((b, i) => (
          <mesh key={b.m.id} position={[b.x, b.h / 2, b.z]} onClick={(e) => { e.stopPropagation(); setSel(i) }} onPointerOver={(e) => { e.stopPropagation(); setHover(i); document.body.style.cursor = 'pointer' }} onPointerOut={() => { setHover((v) => (v === i ? null : v)); document.body.style.cursor = '' }} scale={sel === i ? [1.15, 1.06, 1.15] : hover === i ? [1.08, 1.04, 1.08] : 1}>
            <boxGeometry args={[1.5, b.h, 1.5]} />
            <meshStandardMaterial color={TONE_COLOR[b.tone]} roughness={0.5} emissive={TONE_COLOR[b.tone]} emissiveIntensity={sel === i ? 0.6 : b.tone === 'down' ? 0.35 : 0.05} />
          </mesh>
        ))}
      </Scene3D>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {(['running', 'idle', 'maintenance', 'down'] as MachineTone[]).map((k) => (
          <li key={k} className="flex items-center gap-1.5"><span aria-hidden className="inline-block size-3 rounded-sm" style={{ background: TONE_COLOR[k] }} />{t(`studio.twin.${k}`)}</li>
        ))}
      </ul>
      <p className="text-sm text-muted">{t('studio.twin.axes')}</p>
      <p aria-live="polite" className="mt-1 min-h-6 text-sm">
        {h ? t('studio.twin.hover', { name: h.m.nom, ws: h.m.atelier || '—', state: t(`studio.twin.${h.tone}`), ops: h.m.ops_30d, down: h.m.breakdowns_90d }) : t('studio.twin.legend')}
      </p>
      {s && (
        <DetailPanel
          title={`${s.m.nom} (${s.m.code})`}
          rows={[[t('studio.cap.machine'), s.m.atelier || '—'], [t('studio.twin.state'), t(`studio.twin.${s.tone}`)], [t('studio.twin.ops30'), String(s.m.ops_30d)], [t('studio.twin.running'), String(s.m.ops_running)], [t('studio.twin.breakdowns'), String(s.m.breakdowns_90d)]]}
          explains={t('studio.twin.explain', { name: s.m.nom })}
          links={[{ to: '/production/machines', label: t('studio.detail.openMachines') }, { to: '/production/maintenance', label: t('studio.detail.openMaintenance') }]}
          onClose={() => setSel(null)}
        />
      )}
    </div>
  )
}
