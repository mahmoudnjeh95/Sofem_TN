import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { Flash } from '../../../components/Flash'
import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { StatusBadge } from '../../../components/StatusBadge'
import { api } from '../../../lib/api'

type OpType = { id: number; nom: string; description?: string | null; ordre: number; actif: boolean; created_at?: string; updated_at?: string }
type F = { nom: string; description: string; ordre: string; actif: 'ACTIF' | 'INACTIF' }
type Body = { nom?: string; description?: string; ordre?: number; actif?: boolean }

const FORM = 'opt-form'
const KEY = ['operation-types']   // the active ones, shared by the pickers; this page keeps the whole list under [...KEY, 'all']
const statusOf = (o: OpType) => (o.actif ? 'ACTIF' : 'INACTIF')
const empty = (nextOrdre: number): F => ({ nom: '', description: '', ordre: String(nextOrdre), actif: 'ACTIF' })
const fromType = (o: OpType): F => ({ nom: o.nom, description: o.description ?? '', ordre: String(o.ordre), actif: o.actif ? 'ACTIF' : 'INACTIF' })

export function OperationTypesPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const { data, isLoading, error, refetch } = useQuery({ queryKey: [...KEY, 'all'], queryFn: () => api<OpType[]>('/api/operation-types/all') })
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState<OpType | null>(null)
  const [f, setF] = useState<F>(empty(1))
  const [err, setErr] = useState('')
  const [nameErr, setNameErr] = useState('')
  const [orderErr, setOrderErr] = useState('')
  const [notice, setNotice] = useState('')
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((s) => ({ ...s, [k]: v }))
  const refresh = () => qc.invalidateQueries({ queryKey: KEY })

  const statusOptions = useMemo(() => (['ACTIF', 'INACTIF'] as const).map((v) => ({ value: v, label: t(`status.opt.${v}`) })), [t])
  const statusLabel = (v: string | number) => t(`status.opt.${v}`, { defaultValue: String(v) })

  const save = useMutation({
    mutationFn: ({ id, body }: { id?: number; body: Body }) => api(id ? `/api/operation-types/${id}` : '/api/operation-types', { method: id ? 'PUT' : 'POST', body }),
    onSuccess: refresh,
  })
  const openNew = () => {
    const next = Math.max(0, ...(data ?? []).map((o) => o.ordre)) + 1
    setCur(null); setF(empty(next)); setErr(''); setNameErr(''); setOrderErr(''); setNotice(''); setOpen(true)
  }
  const openRow = (o: OpType) => { setCur(o); setF(fromType(o)); setErr(''); setNameErr(''); setOrderErr(''); setNotice(''); setOpen(true) }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    const nom = f.nom.trim()
    if (!nom) return setNameErr(t('opt.nameRequired'))
    if (!/^-?\d+$/.test(f.ordre.trim())) return setOrderErr(t('opt.orderInvalid'))
    setNameErr(''); setOrderErr('')
    const ordre = Number(f.ordre.trim())
    const description = f.description.trim()
    // The API drops null fields on update, so an edited description is sent as '' to clear it.
    const body: Body = cur
      ? { nom, description, ordre, actif: f.actif === 'ACTIF' }
      : { nom, ordre, ...(description ? { description } : {}) }
    try { await save.mutateAsync({ id: cur?.id, body }); setOpen(false) } catch (x) { setErr((x as Error).message) }
  }

  const columns: Col<OpType>[] = [
    { id: 'ordre', header: t('opt.colOrder'), accessor: (o) => o.ordre, numeric: true, cell: (o) => <span className="num">{o.ordre}</span> },
    { id: 'nom', header: t('opt.colName'), accessor: (o) => o.nom, cell: (o) => <span className="font-medium">{o.nom}</span> },
    { id: 'description', header: t('opt.colDescription'), accessor: (o) => o.description ?? '', cell: (o) => <span className="text-muted">{o.description || '—'}</span> },
    { id: 'statut', header: t('opt.colStatus'), accessor: (o) => statusOf(o), cell: (o) => <StatusBadge kind="opt" value={statusOf(o)} /> },
  ]

  return (
    <div>
      <PageHeader title={t('nav.i.operationTypes')} subtitle={t('opt.subtitle')} actions={<button type="button" onClick={openNew} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover"><Plus size={16} aria-hidden />{t('opt.new')}</button>} />
      <Flash text={notice} />
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="operation-types" rows={data ?? []} columns={columns} getRowId={(o) => o.id} loading={isLoading} onRowClick={openRow} exportName="operation-types"
          facets={[{ id: 'statut', label: t('opt.filterStatus'), accessor: (o) => statusOf(o), format: statusLabel }]} />
      )}
      <Drawer open={open} onOpenChange={setOpen} title={cur ? cur.nom : t('opt.new')} width="max-w-xl"
        footer={<><button type="button" onClick={() => setOpen(false)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button><button type="submit" form={FORM} disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('common.save')}</button></>}>
        {open && (
          <div className="space-y-8">
            <form id={FORM} onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
              <Field label={t('opt.name')} htmlFor="opt-nom" className="sm:col-span-2"><input id="opt-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} autoFocus />{nameErr && <p className="mt-1 text-sm text-danger">{nameErr}</p>}</Field>
              <Field label={t('opt.description')} htmlFor="opt-description" className="sm:col-span-2"><textarea id="opt-description" rows={2} value={f.description} onChange={(e) => set('description', e.target.value)} className={inputCls} /></Field>
              <Field label={t('opt.order')} htmlFor="opt-ordre"><input id="opt-ordre" inputMode="numeric" step={1} value={f.ordre} onChange={(e) => set('ordre', e.target.value)} className={inputCls} />{orderErr && <p className="mt-1 text-sm text-danger">{orderErr}</p>}</Field>
              {cur && <Field label={t('opt.status')} htmlFor="opt-actif"><SmartSelect id="opt-actif" options={statusOptions} value={f.actif} onChange={(v) => set('actif', v === 'INACTIF' ? 'INACTIF' : 'ACTIF')} /></Field>}
              {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger sm:col-span-2">{err}</p>}
            </form>
            {cur && <Delete type={cur} onDone={(message) => { setNotice(message); refresh(); setOpen(false) }} />}
          </div>
        )}
      </Drawer>
    </div>
  )
}

function Delete({ type, onDone }: { type: OpType; onDone: (message: string) => void }) {
  const { t } = useT()
  const [step, setStep] = useState(false)
  const [err, setErr] = useState('')
  const del = useMutation({ mutationFn: () => api<{ message?: string }>(`/api/operation-types/${type.id}`, { method: 'DELETE' }) })
  async function run() { setErr(''); try { const res = await del.mutateAsync(); onDone(res.message ?? '') } catch (x) { setErr((x as Error).message) } }
  return (
    <section className="border-t border-line pt-5">
      <button type="button" onClick={() => { setErr(''); setStep(true) }} className="rounded-md border border-danger px-4 py-2 font-medium text-danger hover:bg-danger-bg">{t('opt.delete')}</button>
      <ConfirmDialog open={step} title={t('opt.delete')} message={t('opt.deleteConfirm')} confirmLabel={t('opt.deleteOk')} confirmDisabled={del.isPending} onCancel={() => setStep(false)} onConfirm={() => void run()}>
        {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      </ConfirmDialog>
    </section>
  )
}
