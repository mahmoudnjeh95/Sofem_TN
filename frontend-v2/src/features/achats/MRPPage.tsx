import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useT } from '../../i18n'
import { LineGrid, type GridCol } from '../../components/line-grid'
import { PageHeader } from '../../components/PageHeader'
import { QueryError } from '../../components/QueryState'
import { useFournisseurs, useMateriaux } from '../../lib/queries'
import { useCreateDABulk, useMRP, type MRPRow } from './achatsApi'
import { useOnChange } from '../../lib/useOnChange'
import { getSession } from '../../lib/api'
import { mayCall } from '../../auth/roles'
import { canOpen } from '../../app/nav'

const primary = 'rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'

export function MRPPage() {
  const { t } = useT()
  const [showAll, setShowAll] = useState(false)
  const { data, isLoading, error, refetch } = useMRP(showAll)
  const matQ = useMateriaux()
  const materiaux = useMemo(() => matQ.data ?? [], [matQ.data])
  const role = getSession()?.role ?? ''
  // A workshop chief raises requests but does not see the supplier master: no supplier column, no 403
  const seesSuppliers = mayCall('suppliers', role)
  const fournQ = useFournisseurs(seesSuppliers)
  const fournisseurs = (fournQ.data ?? []).filter((f) => f.statut !== 'INACTIF')
  const create = useCreateDABulk()
  const [included, setIncluded] = useState<Record<number, boolean>>({})
  const [qty, setQty] = useState<Record<number, number | undefined>>({})
  const [supplier, setSupplier] = useState<Record<number, number | null>>({})
  const [msg, setMsg] = useState('')
  const [skipped, setSkipped] = useState(0)
  const [err, setErr] = useState('')

  // Start from the plan: every suggestion ticked, suggested quantity, and the supplier already linked to the item.
  useOnChange([data, materiaux, fournQ.data], () => {
    if (!data) return
    setIncluded((s) => { const n = { ...s }; for (const r of data.rows) if (!(r.id in n)) n[r.id] = r.action === 'PURCHASE'; return n })
    setQty((s) => { const n = { ...s }; for (const r of data.rows) if (!(r.id in n)) n[r.id] = r.suggested_qty; return n })
    setSupplier((s) => {
      const n = { ...s }
      for (const r of data.rows) if (!(r.id in n)) { const m = materiaux.find((x) => x.id === r.id); n[r.id] = (m?.fournisseur && fournisseurs.find((f) => f.nom === m.fournisseur)?.id) || null }
      return n
    })
  })

  const rows = data?.rows ?? []
  const picked = rows.filter((r) => included[r.id] && (qty[r.id] ?? 0) > 0)

  const cols: GridCol<MRPRow>[] = [
    { id: 'inc', header: '', kind: 'readonly', width: 'w-12', value: (r) => (included[r.id] ? 'x' : ''), render: (r) => (r.action ? <input type="checkbox" aria-label={t('mrp.include', { name: r.nom })} checked={!!included[r.id]} onChange={(e) => setIncluded((s) => ({ ...s, [r.id]: e.target.checked }))} /> : null) },
    { id: 'nom', header: t('mrp.item'), kind: 'readonly', value: (r) => r.nom, render: (r) => <span className="text-fg">{r.nom} <span className="num text-xs text-muted">{r.code}</span></span> },
    { id: 'on', header: t('mrp.onHand'), kind: 'readonly', align: 'right', width: 'w-24', value: (r) => r.on_hand },
    { id: 'res', header: t('mrp.reserved'), kind: 'readonly', align: 'right', width: 'w-28', value: (r) => r.reserved },
    { id: 'inc2', header: t('mrp.incoming'), kind: 'readonly', align: 'right', width: 'w-28', value: (r) => r.incoming },
    { id: 'req', header: t('mrp.requested'), kind: 'readonly', align: 'right', width: 'w-28', value: (r) => r.requested ?? 0 },
    { id: 'net', header: t('mrp.net'), kind: 'readonly', align: 'right', width: 'w-24', value: (r) => r.net, render: (r) => <span className={r.net < 0 ? 'font-semibold text-danger' : 'text-fg'}>{r.net}</span> },
    { id: 'rop', header: t('mrp.rop'), kind: 'readonly', align: 'right', width: 'w-28', value: (r) => r.reorder_point },
    { id: 'qty', header: t('mrp.qty'), kind: 'number', align: 'right', width: 'w-36', ariaLabel: t('mrp.qty'), value: (r) => qty[r.id] },
    ...(seesSuppliers ? [{ id: 'sup', header: t('mrp.supplier'), kind: 'select', width: 'w-52', ariaLabel: t('mrp.supplier'), loading: fournQ.isLoading, options: fournisseurs.map((f) => ({ value: f.id, label: f.nom })), value: (r: MRPRow) => supplier[r.id] ?? null } as GridCol<MRPRow>] : []),
  ]

  async function submit() {
    setErr(''); setMsg(''); setSkipped(0)
    if (picked.length === 0) return setErr(t('mrp.nothingPicked'))
    try {
      const r = await create.mutateAsync(picked.map((x) => ({ materiau_id: x.id, quantite: qty[x.id] as number, ...(supplier[x.id] != null ? { fournisseur_id: supplier[x.id] as number } : {}) })))
      setMsg(t('mrp.created', { n: r.created })); setSkipped(Math.max(0, picked.length - r.created))
    } catch (e) { setErr((e as Error).message) }
  }

  return (
    <div>
      <PageHeader title={t('nav.i.mrp')} subtitle={data ? t('mrp.summary', { n: data.nb_suggestions, total: data.total_materials }) : undefined}
        actions={<><label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />{t('mrp.showAll')}</label><button type="button" onClick={() => refetch()} className="rounded-md border border-line px-4 py-2 font-medium hover:border-accent">{t('mrp.rerun')}</button></>} />
      {/* outside the list: once the requests exist, the suggestions (and maybe the whole list) go away */}
      {msg && <p role="status" className="mb-4 rounded-md bg-success-bg px-4 py-3 text-success">{msg} {canOpen('/purchasing/requests', role) && <Link to="/purchasing/requests" className="font-semibold underline">{t('mrp.viewRequests')}</Link>}</p>}
      {skipped > 0 && <p className="mb-4 text-sm text-warning">{t('mrp.skipped', { n: skipped })}</p>}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : isLoading ? <p className="text-muted">{t('common.loading')}</p> : rows.length === 0 ? <p className="mt-8 text-center text-muted">{t('mrp.empty')}</p> : (
        <section className="rounded-xl border border-line bg-surface p-5">
          <LineGrid fixedRows rows={rows} columns={cols} addLabel="" removeLabel="" minWidth="min-w-[980px]" onAdd={() => {}} onRemove={() => {}}
            isAuto={(i, c) => c === 'qty' && rows[i].action === 'PURCHASE'}
            onCell={(i, c, v) => {
              const id = rows[i].id
              if (c === 'qty') setQty((s) => ({ ...s, [id]: v === '' || v == null ? undefined : Number(v) }))
              else if (c === 'sup') setSupplier((s) => ({ ...s, [id]: v == null ? null : Number(v) }))
            }} />
          {err && <p role="alert" className="mt-4 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
          <div className="mt-4"><button type="button" disabled={create.isPending} onClick={submit} className={primary}>{t('mrp.create', { n: picked.length })}</button></div>
        </section>
      )}
    </div>
  )
}
