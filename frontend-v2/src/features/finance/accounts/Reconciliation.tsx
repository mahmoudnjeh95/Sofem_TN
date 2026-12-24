import { Flash } from '../../../components/Flash'
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Field, inputCls } from '../../../components/Field'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { api } from '../../../lib/api'
import { LinePayment } from './LinePayment'
import { MANUAL_CATEGORIES, fmtDay, isSameAmount, refreshAccounts, tnd, useRapprochement, useRefresh, type Compte, type ImportResp, type LigneReleve, type Mouvement } from './api'

/** Bank reconciliation: import a statement, match its lines to movements, or post a missing line (fees, interest…). */
export function Reconciliation({ compte, canChief }: { compte: Compte; canChief: boolean }) {
  const { t, i18n } = useT()
  const lang = i18n.language
  const qc = useQueryClient()
  const refresh = useRefresh()
  const rc = useRapprochement(compte.id)
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [sel, setSel] = useState<LigneReleve | null>(null)
  const [pick, setPick] = useState<number | null>(null)
  const [cat, setCat] = useState<string>('FRAIS_BANCAIRES')

  const [asPayment, setAsPayment] = useState(true)
  const isCredit = sel !== null && Number(sel.montant) > 0

  const data = rc.data
  const lines = data?.lignes_non_rapprochees ?? []
  const moves = data?.mouvements_non_rapproches ?? []
  const candidates = (l: LigneReleve): Mouvement[] =>
    moves.filter((m) => (m.sens === 'ENTREE') === (Number(l.montant) > 0) && isSameAmount(Number(m.montant), Math.abs(Number(l.montant))))

  const importMut = useMutation({
    mutationFn: (csv: string) => api<ImportResp>(`/api/tresorerie/comptes/${compte.id}/releve-import`, { method: 'POST', body: { csv } }),
    onSuccess: (r) => {
      refresh()
      setMsg(t('acct.rc.imported', { n: r.importees, m: r.rapprochees, d: r.doublons }))
      setText('')
    },
  })
  const match = useMutation({
    mutationFn: ({ ligne_id, mouvement_id }: { ligne_id: number; mouvement_id: number }) =>
      api('/api/tresorerie/rapprochement/match', { method: 'POST', body: { ligne_id, mouvement_id } }),
    onSuccess: () => { refresh(); setSel(null) },
  })
  const create = useMutation({
    mutationFn: (lid: number) => api(`/api/tresorerie/releve-lignes/${lid}/creer-mouvement`, { method: 'POST', body: { categorie: cat } }),
    onSuccess: () => { refreshAccounts(qc); setSel(null) },
  })

  async function doImport() {
    setErr(''); setMsg('')
    if (!text.trim()) return setErr(t('acct.rc.empty'))
    try { await importMut.mutateAsync(text) } catch (x) { setErr((x as Error).message) }
  }
  async function readFile(f: File | undefined) {
    if (!f) return
    const reader = new FileReader()
    reader.onload = () => setText(String(reader.result ?? ''))
    reader.readAsText(f, 'utf-8')
  }

  const chosen = sel ? (pick ?? candidates(sel)[0]?.id ?? null) : null
  const amountOf = (l: LigneReleve) => (
    <span className={Number(l.montant) < 0 ? 'text-danger' : 'text-success'}>{Number(l.montant) < 0 ? '−' : ''}{tnd(Math.abs(Number(l.montant)), lang)}</span>
  )

  const lineCols: Col<LigneReleve>[] = [
    { id: 'date', header: t('acct.rc.colDate'), accessor: (l) => l.date_operation, cell: (l) => fmtDay(l.date_operation) },
    { id: 'libelle', header: t('acct.rc.colLabel'), accessor: (l) => l.libelle },
    { id: 'montant', header: t('acct.rc.colAmount'), numeric: true, accessor: (l) => Number(l.montant), cell: amountOf },
  ]
  const moveCols: Col<Mouvement>[] = [
    { id: 'date', header: t('acct.rc.colDate'), accessor: (m) => m.date_mvt, cell: (m) => fmtDay(m.date_mvt) },
    { id: 'libelle', header: t('acct.rc.colLabel'), accessor: (m) => m.libelle },
    { id: 'tiers', header: t('acct.rc.colThird'), accessor: (m) => m.tiers },
    { id: 'montant', header: t('acct.rc.colAmount'), numeric: true, accessor: (m) => Number(m.montant), cell: (m) => (
      <span className={m.sens === 'SORTIE' ? 'text-danger' : 'text-success'}>{m.sens === 'SORTIE' ? '−' : ''}{tnd(m.montant, lang)}</span>
    ) },
  ]

  const mutErr = [match.error, create.error].find(Boolean) as Error | undefined
  const candOpts = sel ? candidates(sel).map((m) => ({ value: m.id, label: `${fmtDay(m.date_mvt)} · ${m.libelle ?? ''}${m.tiers ? ` · ${m.tiers}` : ''}` })) : []
  const catOpts = MANUAL_CATEGORIES.map((c) => ({ value: c, label: t(`acct.cat.${c}`) }))

  if (rc.error) return <QueryError error={rc.error} onRetry={() => rc.refetch()} />

  return (
    <div className="space-y-5">
      <section className="space-y-3 rounded-xl border border-line bg-surface-2 p-4">
        <p className="text-sm text-muted">{t('acct.rc.help')}</p>
        <Field label={t('acct.rc.file')} htmlFor="acct-rc-file">
          <input id="acct-rc-file" type="file" accept=".csv,.txt" onChange={(e) => readFile(e.target.files?.[0])} className="text-sm" />
        </Field>
        <Field label={t('acct.rc.paste')} htmlFor="acct-rc-text">
          <textarea id="acct-rc-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} className={`${inputCls} font-mono text-sm`} />
        </Field>
        {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
        <Flash text={msg} className="" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={doImport} disabled={importMut.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('acct.rc.import')}</button>
          <span className="text-sm text-muted">{data?.dernier_releve ? t('acct.rc.last', { date: fmtDay(data.dernier_releve) }) : t('acct.rc.noLast')}</span>
        </div>
      </section>

      {sel && (
        <section className="space-y-3 rounded-xl border border-accent bg-surface-2 p-4">
          <p className="font-medium">{t('acct.rc.selected', { date: fmtDay(sel.date_operation), label: sel.libelle ?? '', amount: tnd(sel.montant, lang) })}</p>
          {candidates(sel).length > 0 ? (
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-64 flex-1">
                <Field label={t('acct.rc.pick')} htmlFor="acct-rc-pick">
                  <SmartSelect id="acct-rc-pick" options={candOpts} value={chosen} onChange={(v) => setPick(v === null ? null : Number(v))} />
                </Field>
              </div>
              <button type="button" disabled={match.isPending || chosen === null} onClick={() => chosen !== null && match.mutate({ ligne_id: sel.id, mouvement_id: chosen })}
                className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('acct.rc.match')}</button>
            </div>
          ) : (
            <div className="space-y-3">
              {isCredit && (
                <div role="radiogroup" aria-label={t('acct.rc.kind')} className="flex flex-wrap gap-4">
                  {([true, false] as const).map((v) => <label key={String(v)} className="flex items-center gap-2"><input type="radio" name="acct-rc-kind" checked={asPayment === v} onChange={() => setAsPayment(v)} />{t(v ? 'acct.rc.kind.client' : 'acct.rc.kind.other')}</label>)}
                </div>
              )}
              {isCredit && asPayment && <LinePayment key={sel.id} line={sel} onDone={(m) => { setMsg(m); setSel(null) }} />}
              {!(isCredit && asPayment) && <p className="text-muted">{t('acct.rc.noCandidate')}</p>}
              {canChief && !(isCredit && asPayment) && (
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-64 flex-1">
                    <Field label={t('acct.rc.createCategory')} htmlFor="acct-rc-cat">
                      <SmartSelect id="acct-rc-cat" options={catOpts} value={cat} onChange={(v) => setCat(v === null ? 'AUTRE' : String(v))} />
                    </Field>
                  </div>
                  <button type="button" disabled={create.isPending} onClick={() => create.mutate(sel.id)} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-60">{t('acct.rc.create')}</button>
                </div>
              )}
            </div>
          )}
          {mutErr && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{mutErr.message}</p>}
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-2">
          <h3 className="font-semibold">{t('acct.rc.linesTitle', { n: lines.length })}</h3>
          {lines.length === 0 && !rc.isLoading ? <p className="text-sm text-success">{t('acct.rc.allMatched')}</p> : (
            <DataTable id="acct-rc-lines" rows={lines} columns={lineCols} getRowId={(l) => l.id} loading={rc.isLoading} pageSize={10}
              onRowClick={(l) => { setSel(l); setPick(null); setErr(''); setMsg(''); setAsPayment(true) }} exportName={`releve-non-rapproches-${compte.code}`} />
          )}
        </div>
        <div className="space-y-2">
          <h3 className="font-semibold">{t('acct.rc.movesTitle', { n: moves.length })}</h3>
          <DataTable id="acct-rc-moves" rows={moves} columns={moveCols} getRowId={(m) => m.id} loading={rc.isLoading} pageSize={10} exportName={`mouvements-non-rapproches-${compte.code}`} />
        </div>
      </div>
    </div>
  )
}
