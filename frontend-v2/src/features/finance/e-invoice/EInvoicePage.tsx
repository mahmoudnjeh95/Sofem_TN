import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Download, FileArchive, RefreshCw, Send, ShieldCheck, ShieldOff, Undo2 } from 'lucide-react'
import { useT } from '../../../i18n'
import { PageHeader } from '../../../components/PageHeader'
import { Stat, StatGrid } from '../../../components/Stat'
import { QueryError } from '../../../components/QueryState'
import { DateInput } from '../../../components/DateInput'
import { Field, inputCls } from '../../../components/Field'
import { api, downloadFile, getSession } from '../../../lib/api'
import { fmtDate, money } from '../../../lib/format'

/** An invoice (FACTURE, TEIF I-11) or a credit note (AVOIR, TEIF I-12 referring to its invoice). */
export type EInvoice = {
  type: 'FACTURE' | 'AVOIR'; id: number; numero: string; date_doc: string; client_id?: number | null; client_nom?: string | null; client_mf?: string | null
  montant_ttc: number; statut: string; efacture_soumise: boolean; efacture_soumise_at?: string | null
  efacture_soumise_par_nom?: string | null; efacture_reference?: string | null; efacture_genere_at?: string | null
  facture_id?: number | null; facture_numero?: string | null
  problemes: string[]; avertissements?: string[]
  /** What TTN said when the document was sent from here (El Fatoora web service). */
  efacture_ttn_statut?: 'ENVOI' | 'DEPOSEE' | 'ACCEPTEE' | 'REJETEE' | 'ERREUR' | null; efacture_ttn_interrompu?: boolean | null; efacture_ttn_message?: string | null; efacture_ttn_envoye_at?: string | null
}
type TtnResult = { type: string; id: number; numero: string; statut: string; message?: string; reference?: string }
const TTN_CHUNK = 5  // the server takes up to 20; 5 keeps each request short (two TTN calls per document)
type Data = { documents: EInvoice[]; counts: { a_soumettre: number; soumises: number; bloquees: number; toutes: number; factures?: number; avoirs?: number }; societe_probleme?: string | null; signature?: { configure: boolean; titulaire?: string | null; valide_au?: string | null; probleme?: string | null }; ttn?: { configure: boolean; environnement?: string | null } }
type Filter = 'a_soumettre' | 'soumises' | 'toutes'
type Kind = 'toutes' | 'FACTURE' | 'AVOIR'
const keyOf = (r: EInvoice) => `${r.type}-${r.id}`
/** Selection keys → the API's {ids, avoir_ids}. */
const split = (keys: string[]) => ({
  ids: keys.filter((k) => k.startsWith('FACTURE-')).map((k) => Number(k.slice(8))),
  avoir_ids: keys.filter((k) => k.startsWith('AVOIR-')).map((k) => Number(k.slice(6))),
})

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium hover:border-accent disabled:opacity-50'
const primary = 'inline-flex items-center gap-2 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50'

export function EInvoicePage() {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const [filter, setFilter] = useState<Filter>('a_soumettre')
  const [kind, setKind] = useState<Kind>('toutes')
  const [du, setDu] = useState('')
  const [au, setAu] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const [ref, setRef] = useState('')
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const isAdmin = getSession()?.role === 'ADMIN'  // Paramètres is admin-only
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['efacture', filter, kind, du, au],
    queryFn: () => api<Data>('/api/efacture', { params: { statut: filter, type: kind, du, au } }),
  })
  const rows = useMemo(() => data?.documents ?? [], [data])
  const visible = new Set(rows.map(keyOf))
  const chosen = sel.filter((k) => visible.has(k))
  const allOn = rows.length > 0 && chosen.length === rows.length
  const fmt = (n: number) => money(Number(n) || 0, 'TND', i18n.language)
  const toggle = (k: string) => setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))

  const mark = useMutation({
    mutationFn: (b: { ids: number[]; avoir_ids: number[]; soumise: boolean; reference?: string }) => api('/api/efacture/statut', { method: 'PUT', body: b }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['efacture'] }); qc.invalidateQueries({ queryKey: ['factures'] }); qc.invalidateQueries({ queryKey: ['avoirs'] }) },
  })

  async function run(fn: () => Promise<unknown>, done?: string) {
    setErr(''); setMsg(''); setBusy(true)
    try { await fn(); if (done) setMsg(done) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const exportZip = (keys: string[]) => run(async () => { await downloadFile('/api/efacture/export', split(keys)); qc.invalidateQueries({ queryKey: ['efacture'] }) }, t('einv.downloaded', { count: keys.length }))
  const exportOne = (r: EInvoice) => run(async () => {
    await downloadFile(r.type === 'AVOIR' ? `/api/efacture/avoirs/${r.id}/xml` : `/api/efacture/${r.id}/xml`)
    qc.invalidateQueries({ queryKey: ['efacture'] })
  })
  const setSubmitted = (keys: string[], soumise: boolean) => run(async () => {
    await mark.mutateAsync({ ...split(keys), soumise, reference: soumise ? ref.trim() || undefined : undefined })
    setSel([]); setRef('')
  }, t(soumise ? 'einv.markedSubmitted' : 'einv.markedPending', { count: keys.length }))

  const ttnOn = !!data?.ttn?.configure
  const canSend = (r: EInvoice) => !r.efacture_soumise && r.problemes.length === 0 && r.efacture_ttn_statut !== 'DEPOSEE'
    && r.efacture_ttn_statut !== 'ACCEPTEE' && (r.efacture_ttn_statut !== 'ENVOI' || !!r.efacture_ttn_interrompu)
  const canRefresh = (r: EInvoice) => r.efacture_ttn_statut === 'DEPOSEE' || (r.efacture_ttn_statut === 'ENVOI' && !r.efacture_ttn_interrompu)
  /** Send (or refresh) in chunks the server accepts; the outcome is summed up, with every problem named. */
  const ttnCall = (path: string, keys: string[]) => run(async () => {
    const all: TtnResult[] = []
    let stopped: string | null = null
    const notSent = (part: string[]) => part.forEach((k) => {
      const row = rows.find((r) => keyOf(r) === k)
      all.push({ type: row?.type ?? 'FACTURE', id: row?.id ?? 0, numero: row?.numero ?? k, statut: 'NON_ENVOYEE' })
    })
    try {
      for (let i = 0; i < keys.length; i += TTN_CHUNK) {
        const part = keys.slice(i, i + TTN_CHUNK)
        // A failed chunk (TTN unreachable, refused) stops the rest; what was already sent stays reported
        if (stopped) { notSent(part); continue }
        try {
          const r = await api<{ resultats: TtnResult[] }>(path, { method: 'POST', body: split(part) })
          all.push(...r.resultats)
          const err = r.resultats.find((x) => x.statut === 'ERREUR')
          if (err) stopped = err.message ?? t('einv.ttn.st.ERREUR')
        } catch (e) {
          if (!all.length) throw e
          stopped = e instanceof Error ? e.message : String(e)
          notSent(part)
        }
      }
    } finally {
      qc.invalidateQueries({ queryKey: ['efacture'] }); qc.invalidateQueries({ queryKey: ['factures'] }); qc.invalidateQueries({ queryKey: ['avoirs'] })
    }
    setSel([])
    const counts = new Map<string, number>()
    for (const r of all) counts.set(r.statut, (counts.get(r.statut) ?? 0) + 1)
    const text = t('einv.ttn.summary', { list: [...counts].map(([k, n]) => t(`einv.ttn.n.${k}`, { count: n })).join(', ') })
    const bad = all.filter((r) => ['REJETEE', 'ERREUR', 'BLOQUEE', 'NON_ENVOYEE'].includes(r.statut))
    if (stopped) bad.unshift({ type: 'FACTURE', id: 0, numero: '—', statut: 'ERREUR', message: t('einv.ttn.stopped', { error: stopped }) })
    if (bad.length) throw new Error([text, ...bad.map((r) => `${r.numero} : ${r.message ?? t(`einv.ttn.st.${r.statut}`)}`)].join('\n'))
    setMsg(text)
  })
  const sendTtn = (keys: string[]) => {
    if (window.confirm(t('einv.ttn.confirm', { count: keys.length, env: data?.ttn?.environnement ?? '' }))) void ttnCall('/api/efacture/ttn/envoyer', keys)
  }
  const refreshTtn = (keys: string[]) => ttnCall('/api/efacture/ttn/actualiser', keys)
  const chosenRows = rows.filter((r) => chosen.includes(keyOf(r)))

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
        {data?.signature && (data.signature.configure ? data.signature.probleme ? (
          <div role="alert" data-testid="einv-sign" className="flex flex-wrap items-center gap-2 rounded-md bg-danger-bg px-4 py-3 text-danger">
            <AlertTriangle size={16} aria-hidden /><span className="font-medium">{data.signature.probleme}</span>
            {isAdmin ? <Link to="/admin/settings" className="font-medium underline">{t('einv.openSettings')}</Link> : <span>{t('einv.askAdminCert')}</span>}
          </div>
        ) : (
          <p data-testid="einv-sign" className="flex items-start gap-2 rounded-md bg-success-bg px-4 py-3 text-success">
            <ShieldCheck size={16} aria-hidden /><span className="min-w-0 flex-1">{t('einv.signed', { name: data.signature.titulaire ?? '', date: fmtDate(data.signature.valide_au) })}</span>
          </p>
        ) : (
          <p data-testid="einv-sign" className="flex flex-wrap items-center gap-2 rounded-md bg-info-bg px-4 py-3 text-info">
            <ShieldOff size={16} aria-hidden /><span>{t('einv.unsigned')}</span>
            {isAdmin ? <Link to="/admin/settings" className="font-medium underline">{t('einv.importCert')}</Link> : <span>{t('einv.askAdminCert')}</span>}
          </p>
        ))}
        {data && !ttnOn && (
          <p data-testid="einv-ttn-off" className="flex flex-wrap items-center gap-2 rounded-md bg-surface-2 px-4 py-3 text-sm text-muted">
            <Send size={16} aria-hidden /><span>{t('einv.ttn.off')}</span>
            {isAdmin && <Link to="/admin/settings" className="font-medium underline">{t('einv.ttn.configure')}</Link>}
          </p>
        )}
        {ttnOn && data?.ttn?.environnement === 'TEST' && (
          <p data-testid="einv-ttn-test" className="rounded-md bg-info-bg px-4 py-3 text-sm text-info">{t('einv.ttn.testEnv')}</p>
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
            <div role="group" aria-label={t('einv.kind')} className="flex flex-wrap gap-2">
              {(['toutes', 'FACTURE', 'AVOIR'] as Kind[]).map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setSel([]) }}
                  className={`rounded-md border px-3 py-1.5 text-sm font-medium ${kind === k ? 'border-accent bg-accent-bg text-accent' : 'border-line text-muted hover:text-fg'}`}>
                  {t(`einv.kind.${k}`)}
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
              <input type="checkbox" checked={allOn} disabled={rows.length === 0} onChange={() => setSel(allOn ? [] : rows.map(keyOf))} />
              {chosen.length ? t('einv.selected', { count: chosen.length }) : t('einv.selectAll')}
            </label>
            <div className="grid w-full grid-cols-2 gap-2 sm:ml-auto sm:flex sm:w-auto sm:flex-wrap sm:items-center">
              {ttnOn && <button type="button" className={`${primary} col-span-2 justify-center`} disabled={!chosenRows.some(canSend) || busy} onClick={() => sendTtn(chosenRows.filter(canSend).map(keyOf))}><Send size={16} aria-hidden />{t('einv.ttn.send')}</button>}
              {ttnOn && chosenRows.some(canRefresh) && <button type="button" className={`${btn} col-span-2 justify-center`} disabled={busy} onClick={() => refreshTtn(chosenRows.filter(canRefresh).map(keyOf))}><RefreshCw size={16} aria-hidden />{t('einv.ttn.refresh')}</button>}
              <button type="button" className={`${ttnOn ? btn : primary} col-span-2 justify-center`} disabled={!chosen.length || busy} onClick={() => exportZip(chosen)}><FileArchive size={16} aria-hidden />{t('einv.downloadZip')}</button>
              <input aria-label={t('einv.reference')} placeholder={t('einv.referencePh')} value={ref} onChange={(e) => setRef(e.target.value)} className={`${inputCls} col-span-2 py-1.5 sm:w-40`} />
              <button type="button" className={btn} disabled={!chosen.length || busy} onClick={() => setSubmitted(chosen, true)} style={{ justifyContent: 'center' }}><CheckCircle2 size={16} aria-hidden />{t('einv.markSubmitted')}</button>
              <button type="button" className={btn} disabled={!chosen.length || busy} onClick={() => setSubmitted(chosen, false)} style={{ justifyContent: 'center' }}><Undo2 size={16} aria-hidden />{t('einv.markPending')}</button>
            </div>
          </div>
          {err && <p role="alert" className="mt-3 whitespace-pre-line rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
          {msg && <p role="status" className="mt-3 rounded-md bg-success-bg px-4 py-3 text-success">{msg}</p>}

          {error ? <div className="mt-4"><QueryError error={error} onRetry={() => refetch()} /></div>
            : isLoading ? <p className="mt-4 text-muted">{t('common.loading')}</p>
              : rows.length === 0 ? <p className="mt-4 text-muted">{t(filter === 'a_soumettre' ? 'einv.emptyPending' : 'einv.empty')}</p>
                : (
                  <ul className="mt-3 divide-y divide-line">
                    {rows.map((r) => (
                      <li key={keyOf(r)} data-testid={`einv-row-${keyOf(r)}`} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
                        <input type="checkbox" className="mt-1" aria-label={t('einv.selectOne', { numero: r.numero })} checked={sel.includes(keyOf(r))} onChange={() => toggle(keyOf(r))} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-3">
                            <Link to={r.type === 'AVOIR' ? '/sales/credit-notes' : `/sales/invoices/${r.id}`} className="num font-semibold text-accent hover:underline">{r.numero}</Link>
                            {r.type === 'AVOIR' && <span className="rounded bg-info-bg px-1.5 py-0.5 text-xs font-semibold text-info">{t('einv.creditNote')}</span>}
                            <span className="text-sm text-muted">{fmtDate(r.date_doc)}</span>
                            <span className="num ml-auto font-medium">{fmt(r.montant_ttc)}</span>
                          </div>
                          <p className="truncate">{r.client_nom || '—'}</p>
                          {r.type === 'AVOIR' && r.facture_numero && <p className="text-sm text-muted">{t('einv.onInvoice')} <Link to={`/sales/invoices/${r.facture_id}`} className="num underline">{r.facture_numero}</Link></p>}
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
                          {r.efacture_ttn_statut && r.efacture_ttn_statut !== 'ACCEPTEE' && (
                            <p data-testid={`einv-ttn-${keyOf(r)}`} className={`text-sm ${canRefresh(r) ? 'text-info' : 'text-danger'}`}>
                              {t(`einv.ttn.row.${r.efacture_ttn_statut === 'ENVOI' && r.efacture_ttn_interrompu ? 'ENVOI_STALE' : r.efacture_ttn_statut}`, { date: fmtDate(r.efacture_ttn_envoye_at) })}
                              {r.efacture_ttn_message && r.efacture_ttn_statut !== 'DEPOSEE' ? ` : ${r.efacture_ttn_message}` : ''}
                            </p>
                          )}
                          {r.efacture_ttn_statut === 'ACCEPTEE' && <p className="text-sm text-success">{t('einv.ttn.row.ACCEPTEE')}</p>}
                          {!r.efacture_soumise && (r.avertissements ?? []).map((w) => <p key={w} className="text-sm text-warning">⚠ {w}</p>)}
                        </div>
                        <div className="flex w-full flex-wrap gap-2 pl-7 sm:w-auto sm:pl-0">
                          {ttnOn && canSend(r) && <button type="button" className={btn} disabled={busy} onClick={() => sendTtn([keyOf(r)])} aria-label={t('einv.ttn.sendOne', { numero: r.numero })}><Send size={16} aria-hidden />TTN</button>}
                          {ttnOn && canRefresh(r) && <button type="button" className={btn} disabled={busy} onClick={() => refreshTtn([keyOf(r)])} aria-label={t('einv.ttn.refreshOne', { numero: r.numero })}><RefreshCw size={16} aria-hidden /><span className="hidden sm:inline">{t('einv.ttn.refreshShort')}</span></button>}
                          <button type="button" className={btn} disabled={busy || (!r.efacture_soumise && r.problemes.length > 0)} onClick={() => exportOne(r)}
                            aria-label={t('einv.downloadOne', { numero: r.numero })} title={t('einv.downloadOne', { numero: r.numero })}><Download size={16} aria-hidden /><span className="hidden sm:inline">XML</span></button>
                          {r.efacture_soumise
                            ? <button type="button" className={btn} disabled={busy} onClick={() => setSubmitted([keyOf(r)], false)}>{t('einv.markPendingOne')}</button>
                            : <button type="button" className={btn} disabled={busy} onClick={() => setSubmitted([keyOf(r)], true)}>{t('einv.markSubmittedOne')}</button>}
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
