import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Download, FileArchive, Undo2 } from 'lucide-react'
import { useT } from '../../../i18n'
import { PageHeader } from '../../../components/PageHeader'
import { Stat, StatGrid } from '../../../components/Stat'
import { QueryError } from '../../../components/QueryState'
import { DateInput } from '../../../components/DateInput'
import { Field, inputCls } from '../../../components/Field'
import { api, downloadFile, getSession } from '../../../lib/api'
import { fmtDate, money } from '../../../lib/format'

export type EInvoice = {
  id: number; numero: string; date_facture: string; client_id?: number | null; client_nom?: string | null; client_mf?: string | null
  montant_ttc: number; statut: string; efacture_soumise: boolean; efacture_soumise_at?: string | null
  efacture_soumise_par_nom?: string | null; efacture_reference?: string | null; efacture_genere_at?: string | null
  problemes: string[]
}
type Data = { factures: EInvoice[]; counts: { a_soumettre: number; soumises: number; bloquees: number; toutes: number }; societe_probleme?: string | null }
type Filter = 'a_soumettre' | 'soumises' | 'toutes'

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-accent disabled:opacity-50'
const primary = 'inline-flex items-center gap-2 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50'

export function EInvoicePage() {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const [filter, setFilter] = useState<Filter>('a_soumettre')
  const [du, setDu] = useState('')
  const [au, setAu] = useState('')
  const [sel, setSel] = useState<number[]>([])
  const [ref, setRef] = useState('')
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const isAdmin = getSession()?.role === 'ADMIN'  // Paramètres is admin-only
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['efacture', filter, du, au],
    queryFn: () => api<Data>('/api/efacture', { params: { statut: filter, du, au } }),
  })
  const rows = useMemo(() => data?.factures ?? [], [data])
  const visible = new Set(rows.map((r) => r.id))
  const chosen = sel.filter((id) => visible.has(id))
  const allOn = rows.length > 0 && chosen.length === rows.length
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)
  const toggle = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  const mark = useMutation({
    mutationFn: (b: { ids: number[]; soumise: boolean; reference?: string }) => api('/api/efacture/statut', { method: 'PUT', body: b }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['efacture'] }); qc.invalidateQueries({ queryKey: ['factures'] }) },
  })

  async function run(fn: () => Promise<unknown>, done?: string) {
    setErr(''); setMsg(''); setBusy(true)
    try { await fn(); if (done) setMsg(done) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const exportZip = (ids: number[]) => run(async () => { await downloadFile('/api/efacture/export', { ids }); qc.invalidateQueries({ queryKey: ['efacture'] }) }, t('einv.downloaded', { count: ids.length }))
  const exportOne = (r: EInvoice) => run(async () => { await downloadFile(`/api/efacture/${r.id}/xml`); qc.invalidateQueries({ queryKey: ['efacture'] }) })
  const setSubmitted = (ids: number[], soumise: boolean) => run(async () => {
    await mark.mutateAsync({ ids, soumise, reference: soumise ? ref.trim() || undefined : undefined })
    setSel([]); setRef('')
  }, t(soumise ? 'einv.markedSubmitted' : 'einv.markedPending', { count: ids.length }))

  const tabs: Filter[] = ['a_soumettre', 'soumises', 'toutes']
  return (
    <div>
      <PageHeader title={t('einv.title')} subtitle={t('einv.subtitle')} />
      <div className="max-w-6xl space-y-5">
        {data?.societe_probleme && (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md bg-warning-bg px-4 py-3 text-warning">
            <AlertTriangle size={16} aria-hidden /><span className="font-medium">{data.societe_probleme}</span>
            {isAdmin ? <Link to="/admin/settings" className="font-medium underline">{t('einv.openSettings')}</Link> : <span>{t('einv.askAdmin')}</span>}
          </div>
        )}
        <StatGrid cols={3}>
          <Stat testId="einv-pending" label={t('einv.count.pending')} value={data?.counts.a_soumettre ?? 0} tone={data?.counts.a_soumettre ? 'warning' : undefined} />
          <Stat testId="einv-blocked" label={t('einv.count.blocked')} value={data?.counts.bloquees ?? 0} tone={data?.counts.bloquees ? 'danger' : undefined} />
          <Stat testId="einv-submitted" label={t('einv.count.submitted')} value={data?.counts.soumises ?? 0} tone="success" />
        </StatGrid>

        <section className="rounded-xl border border-line bg-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-end gap-3">
            <div role="group" aria-label={t('einv.filter')} className="flex flex-wrap gap-2">
              {tabs.map((k) => (
                <button key={k} type="button" aria-pressed={filter === k} onClick={() => { setFilter(k); setSel([]) }}
                  className={`rounded-md border px-3 py-1.5 text-sm font-medium ${filter === k ? 'border-accent bg-accent-bg text-accent' : 'border-line text-muted hover:text-fg'}`}>
                  {t(`einv.tab.${k}`)}{data ? ` (${k === 'a_soumettre' ? data.counts.a_soumettre : k === 'soumises' ? data.counts.soumises : data.counts.toutes})` : ''}
                </button>
              ))}
            </div>
            <div className="ml-auto flex flex-wrap gap-3">
              <Field label={t('einv.from')} htmlFor="einv-du"><DateInput id="einv-du" value={du} onChange={(e) => setDu(e.target.value)} className={inputCls} /></Field>
              <Field label={t('einv.to')} htmlFor="einv-au"><DateInput id="einv-au" value={au} onChange={(e) => setAu(e.target.value)} className={inputCls} /></Field>
            </div>
          </div>

          {/* Bulk actions on the selection */}
          <div data-testid="einv-bulk" className="mt-4 flex flex-wrap items-center gap-2 rounded-md bg-surface-2 px-3 py-2">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={allOn} disabled={rows.length === 0} onChange={() => setSel(allOn ? [] : rows.map((r) => r.id))} />
              {chosen.length ? t('einv.selected', { count: chosen.length }) : t('einv.selectAll')}
            </label>
            <div className="grid w-full grid-cols-2 gap-2 sm:ml-auto sm:flex sm:w-auto sm:flex-wrap sm:items-center">
              <button type="button" className={`${primary} col-span-2 justify-center`} disabled={!chosen.length || busy} onClick={() => exportZip(chosen)}><FileArchive size={16} aria-hidden />{t('einv.downloadZip')}</button>
              <input aria-label={t('einv.reference')} placeholder={t('einv.referencePh')} value={ref} onChange={(e) => setRef(e.target.value)} className={`${inputCls} col-span-2 py-1.5 sm:w-40`} />
              <button type="button" className={btn} disabled={!chosen.length || busy} onClick={() => setSubmitted(chosen, true)} style={{ justifyContent: 'center' }}><CheckCircle2 size={16} aria-hidden />{t('einv.markSubmitted')}</button>
              <button type="button" className={btn} disabled={!chosen.length || busy} onClick={() => setSubmitted(chosen, false)} style={{ justifyContent: 'center' }}><Undo2 size={16} aria-hidden />{t('einv.markPending')}</button>
            </div>
          </div>
          {err && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
          {msg && <p role="status" className="mt-3 rounded-md bg-success-bg px-4 py-3 text-success">{msg}</p>}

          {error ? <div className="mt-4"><QueryError error={error} onRetry={() => refetch()} /></div>
            : isLoading ? <p className="mt-4 text-muted">{t('common.loading')}</p>
              : rows.length === 0 ? <p className="mt-4 text-muted">{t(filter === 'a_soumettre' ? 'einv.emptyPending' : 'einv.empty')}</p>
                : (
                  <ul className="mt-3 divide-y divide-line">
                    {rows.map((r) => (
                      <li key={r.id} data-testid={`einv-row-${r.id}`} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
                        <input type="checkbox" className="mt-1" aria-label={t('einv.selectOne', { numero: r.numero })} checked={sel.includes(r.id)} onChange={() => toggle(r.id)} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-3">
                            <Link to={`/sales/invoices/${r.id}`} className="num font-semibold text-accent hover:underline">{r.numero}</Link>
                            <span className="text-sm text-muted">{fmtDate(r.date_facture)}</span>
                            <span className="num ml-auto font-medium">{fmt(r.montant_ttc)}</span>
                          </div>
                          <p className="truncate">{r.client_nom || '—'}</p>
                          {r.efacture_soumise ? (
                            <p className="text-sm text-success">
                              {t('einv.submittedOn', { date: fmtDate(r.efacture_soumise_at), who: r.efacture_soumise_par_nom ?? '—' })}
                              {r.efacture_reference && <> · {t('einv.ref')} <span className="num">{r.efacture_reference}</span></>}
                            </p>
                          ) : r.problemes.length > 0 ? (
                            <div className="text-sm text-danger">
                              <ul>{r.problemes.map((p) => <li key={p}>{p}</li>)}</ul>
                              {r.problemes.some((p) => p.includes('du client')) && <Link to="/sales/customers" className="font-medium underline">{t('einv.fixCustomer')}</Link>}
                            </div>
                          ) : (
                            <p className="text-sm text-warning">{t('einv.pending')}{r.efacture_genere_at ? ` · ${t('einv.generatedOn', { date: fmtDate(r.efacture_genere_at) })}` : ''}</p>
                          )}
                        </div>
                        <div className="flex w-full gap-2 pl-7 sm:w-auto sm:pl-0">
                          <button type="button" className={btn} disabled={busy || (!r.efacture_soumise && r.problemes.length > 0)} onClick={() => exportOne(r)}
                            aria-label={t('einv.downloadOne', { numero: r.numero })} title={t('einv.downloadOne', { numero: r.numero })}><Download size={16} aria-hidden /><span className="hidden sm:inline">XML</span></button>
                          {r.efacture_soumise
                            ? <button type="button" className={btn} disabled={busy} onClick={() => setSubmitted([r.id], false)}>{t('einv.markPendingOne')}</button>
                            : <button type="button" className={btn} disabled={busy} onClick={() => setSubmitted([r.id], true)}>{t('einv.markSubmittedOne')}</button>}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
        </section>
        <p className="text-sm text-muted">{t('einv.howto')}</p>
      </div>
    </div>
  )
}
