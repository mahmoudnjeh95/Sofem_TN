import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { DateInput } from '../../../components/DateInput'
import { Field, inputCls } from '../../../components/Field'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { api, ApiError, downloadFile } from '../../../lib/api'
import { isoToday } from '../../../lib/dates'
import { fmtDate, money } from '../../../lib/format'
import { previewPdf } from '../../../lib/pdfViewer'
import {
  TYPES_ATTESTATION, accountOptions, isChief, useAttestations, useComptes, useEmployes, useOrdres,
  type Attestation, type OrdreVirement, type Rejet,
} from './api'
import { alertCls, btn, btnPrimary, CancelPanel, okCls, Panel } from './Panels'

const linkBtn = 'rounded px-2 py-1 text-sm text-accent hover:bg-accent-bg disabled:opacity-40'

/** Livre de paie (P1.5) and état mensuel de paie (P1.8): one period or one year, PDF / Excel / CSV. */
export function DocumentsTab() {
  const { t } = useT()
  const [periode, setPeriode] = useState(isoToday().slice(0, 7))
  const [annee, setAnnee] = useState(isoToday().slice(0, 4))
  const [err, setErr] = useState('')
  const fail = (x: unknown) => setErr((x as Error).message)
  const pdf = (url: string, title: string, filename: string) => { setErr(''); previewPdf(url, { title, filename }).catch(fail) }
  const file = (url: string) => { setErr(''); downloadFile(url).catch(fail) }
  return (
    <div className="space-y-5">
      {err && <p role="alert" className={alertCls}>{err}</p>}
      <Panel title={t('pay.docs.month')}>
        <Field label={t('pay.period')} htmlFor="doc-periode"><input id="doc-periode" type="month" value={periode} onChange={(e) => setPeriode(e.target.value)} className={`${inputCls} w-44`} /></Field>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} disabled={!periode} onClick={() => pdf(`/api/paie/livre?periode=${periode}`, t('pay.docs.livre'), `livre-paie-${periode}.pdf`)}>{t('pay.docs.livrePdf')}</button>
          <button type="button" className={btn} disabled={!periode} onClick={() => file(`/api/paie/livre?periode=${periode}&format=xlsx`)}>{t('pay.docs.xlsx')}</button>
          <button type="button" className={btn} disabled={!periode} onClick={() => file(`/api/paie/livre?periode=${periode}&format=csv`)}>{t('pay.docs.csv')}</button>
        </div>
        <p className="text-sm text-muted">{t('pay.docs.livreHint')}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} disabled={!periode} onClick={() => pdf(`/api/paie/recap?periode=${periode}`, t('pay.docs.recap'), `recap-paie-${periode}.pdf`)}>{t('pay.docs.recapPdf')}</button>
          <button type="button" className={btn} disabled={!periode} onClick={() => file(`/api/paie/recap?periode=${periode}&format=xlsx`)}>{t('pay.docs.xlsx')}</button>
        </div>
        <p className="text-sm text-muted">{t('pay.docs.recapHint')}</p>
      </Panel>
      <Panel title={t('pay.docs.year')}>
        <Field label={t('pay.docs.annee')} htmlFor="doc-annee"><input id="doc-annee" inputMode="numeric" value={annee} onChange={(e) => setAnnee(e.target.value)} className={`${inputCls} w-28`} /></Field>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} disabled={!/^\d{4}$/.test(annee)} onClick={() => pdf(`/api/paie/livre?annee=${annee}`, t('pay.docs.livreAnnuel'), `livre-paie-${annee}.pdf`)}>{t('pay.docs.livrePdf')}</button>
          <button type="button" className={btn} disabled={!/^\d{4}$/.test(annee)} onClick={() => file(`/api/paie/livre?annee=${annee}&format=xlsx`)}>{t('pay.docs.xlsx')}</button>
        </div>
      </Panel>
    </div>
  )
}

/** Ordres de virement des salaires (P1.6): prepare, letter to the bank, bank file, sent, executed, cancelled. */
export function VirementsTab() {
  const { t, i18n } = useT()
  const qc = useQueryClient()
  const [periode, setPeriode] = useState(isoToday().slice(0, 7))
  const [compte, setCompte] = useState<number | null>(null)
  const [dateExec, setDateExec] = useState(isoToday())
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [rejets, setRejets] = useState<Rejet[]>([])
  const [alertes, setAlertes] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [cancel, setCancel] = useState<OrdreVirement | null>(null)
  const comptes = useComptes()
  const { data, isLoading, error, refetch } = useOrdres(periode)
  const $ = (n: number) => money(n, 'TND', i18n.language)
  const refresh = () => qc.invalidateQueries({ queryKey: ['paie'] })
  const run = async (f: () => Promise<unknown>, ok?: string) => {
    setErr(''); setNote(''); setBusy(true)
    try { await f(); if (ok) setNote(ok); await refresh() } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  async function create() {
    setRejets([]); setAlertes([])
    await run(async () => {
      try {
        const r = await api<{ numero: string; nb: number; total: number; rejets: Rejet[]; alertes: string[] }>('/api/paie/virements', { method: 'POST', body: { periode, date_execution: dateExec, ...(compte ? { compte_id: compte } : {}) } })
        setRejets(r.rejets ?? []); setAlertes(r.alertes ?? [])
        setNote(t('pay.ov.created', { numero: r.numero, n: r.nb, total: $(r.total) }))
      } catch (x) {
        const d = (x as ApiError).body as { detail?: { rejets?: Rejet[] } } | undefined
        if (x instanceof ApiError && d?.detail?.rejets) setRejets(d.detail.rejets)
        throw x
      }
    })
  }
  const act = (o: OrdreVirement, what: 'envoyer' | 'executer') => run(() => api(`/api/paie/virements/${o.id}/${what}`, { method: 'POST', body: {} }), t(`pay.ov.done.${what}`, { numero: o.numero }))
  const cols: Col<OrdreVirement>[] = [
    { id: 'numero', header: t('pay.ov.numero'), accessor: (o) => o.numero, cell: (o) => <span className="font-medium">{o.numero}</span> },
    { id: 'date', header: t('pay.ov.dateExec'), accessor: (o) => o.date_execution, cell: (o) => fmtDate(o.date_execution) },
    { id: 'nb', header: t('pay.ov.nb'), accessor: (o) => o.nb, numeric: true },
    { id: 'total', header: t('pay.ov.total'), accessor: (o) => o.total, numeric: true, cell: (o) => <b className="num">{$(Number(o.total))}</b> },
    { id: 'statut', header: t('pay.col.status'), accessor: (o) => o.statut, cell: (o) => t(`pay.ov.statut.${o.statut}`) },
    { id: 'act', header: t('pay.col.actions'), accessor: () => '', sortable: false, cell: (o) => (
      <span className="flex flex-wrap gap-1">
        <button type="button" className={linkBtn} onClick={() => previewPdf(`/api/paie/virements/${o.id}/lettre.pdf`, { title: o.numero, filename: `${o.numero}.pdf` }).catch((x) => setErr((x as Error).message))}>{t('pay.ov.lettre')}</button>
        {o.statut !== 'ANNULE' && <button type="button" className={linkBtn} onClick={() => downloadFile(`/api/paie/virements/${o.id}/fichier`).catch((x) => setErr((x as Error).message))}>{t('pay.ov.fichier')}</button>}
        {o.statut === 'PREPARE' && <button type="button" className={linkBtn} disabled={busy} onClick={() => act(o, 'envoyer')}>{t('pay.ov.envoyer')}</button>}
        {(o.statut === 'PREPARE' || o.statut === 'ENVOYE') && <button type="button" className={linkBtn} disabled={busy} onClick={() => act(o, 'executer')}>{t('pay.ov.executer')}</button>}
        {(o.statut === 'PREPARE' || o.statut === 'ENVOYE') && <button type="button" className="rounded px-2 py-1 text-sm text-danger hover:bg-danger-bg" onClick={() => setCancel(o)}>{t('common.cancel')}</button>}
      </span>
    ) },
  ]
  return (
    <div>
      <Panel title={t('pay.ov.new')}>
        <p className="text-sm text-muted">{t('pay.ov.hint')}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('pay.period')} htmlFor="ov-periode"><input id="ov-periode" type="month" value={periode} onChange={(e) => setPeriode(e.target.value)} className={inputCls} /></Field>
          <Field label={t('pay.ov.compte')} htmlFor="ov-compte"><SmartSelect id="ov-compte" options={accountOptions(comptes.data?.comptes, 'VIREMENT')} value={compte} clearable loading={comptes.isLoading} placeholder={t('pay.ov.compteDefault')} onChange={(v) => setCompte(v === null ? null : Number(v))} /></Field>
          <Field label={t('pay.ov.dateExec')} htmlFor="ov-date"><DateInput id="ov-date" value={dateExec} onChange={(e) => setDateExec(e.target.value)} className={inputCls} /></Field>
        </div>
        <button type="button" onClick={create} disabled={busy || !periode || !dateExec} className={btnPrimary}>{t('pay.ov.create')}</button>
      </Panel>
      {note && <p role="status" className={`${okCls} mb-3`}>{note}</p>}
      {err && <p role="alert" className={`${alertCls} mb-3`}>{err}</p>}
      {alertes.length > 0 && <ul className="mb-3 rounded-md bg-warning-bg px-3 py-2 text-warning">{alertes.map((a) => <li key={a}>{a}</li>)}</ul>}
      {rejets.length > 0 && (
        <div className="mb-3 rounded-md bg-warning-bg px-3 py-2 text-warning"><p className="font-medium">{t('pay.ov.rejets')}</p>
          <ul className="space-y-1">{rejets.map((r) => (
            <li key={r.salaire_id}>{r.nom} ({r.numero}) — {r.motif}
              {r.ecarts?.net_a_payer && <> · {t('pay.ov.netChange', { from: $(r.ecarts.net_a_payer[0]), to: $(r.ecarts.net_a_payer[1]) })}</>}
              {r.code === 'RECALCUL_REQUIS' && isChief() && (
                <button type="button" className={`${linkBtn} ml-2`} disabled={busy}
                  onClick={() => run(async () => {
                    const res = await api<{ statut?: string }>(`/api/paie/salaires/${r.salaire_id}/recalculer`, { method: 'POST', body: { date_paiement: dateExec } })
                    setRejets((rs) => rs.filter((x) => x.salaire_id !== r.salaire_id))
                    // review RF.1: in a filed CNSS quarter only the tax is recomputed and the slip stays validated
                    setNote(t(res?.statut === 'VALIDE' ? 'pay.ov.recalcDoneValid' : 'pay.ov.recalcDone', { numero: r.numero }))
                  })}>
                  {t('pay.ov.recalc')}</button>)}
            </li>))}</ul></div>
      )}
      {cancel && <CancelPanel title={t('pay.ov.cancelTitle', { numero: cancel.numero })} onClose={() => setCancel(null)}
        onConfirm={async (motif) => { await api(`/api/paie/virements/${cancel.id}/annuler`, { method: 'POST', body: { motif } }); setCancel(null); setNote(t('pay.ov.done.annuler', { numero: cancel.numero })); await refresh() }} />}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="pay-virements" rows={data?.ordres ?? []} columns={cols} getRowId={(o) => o.id} loading={isLoading} exportName={`virements-${periode}`} empty={{ text: t('pay.ov.empty') }} />
      )}
    </div>
  )
}

/** Attestations de travail / de salaire and certificats de travail (P1.7). */
export function AttestationsTab() {
  const { t } = useT()
  const qc = useQueryClient()
  const chief = isChief()
  const emps = useEmployes()
  const { data, isLoading, error, refetch } = useAttestations()
  const [type, setType] = useState<string>('ATTESTATION_TRAVAIL')
  const [emp, setEmp] = useState<number | null>(null)
  const [objet, setObjet] = useState('')
  const [contrat, setContrat] = useState(false)
  const [mode, setMode] = useState('MOYENNE')
  const [nbMois, setNbMois] = useState('')
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [cancel, setCancel] = useState<Attestation | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['paie', 'attestations'] })
  const pdf = (a: Attestation) => previewPdf(`/api/paie/attestations/${a.id}/pdf`, { title: a.numero, filename: `${a.numero}.pdf` }).catch((x) => setErr((x as Error).message))
  async function issue() {
    setErr(''); setNote('')
    if (!emp) { setErr(t('pay.att.employeeRequired')); return }
    const body: Record<string, unknown> = { type, employe_id: emp }
    if (objet.trim()) body.objet = objet.trim()
    if (type === 'ATTESTATION_TRAVAIL') body.mention_contrat = contrat
    if (type === 'ATTESTATION_SALAIRE') { body.salaire_mode = mode; if (mode === 'MOYENNE' && nbMois.trim()) body.nb_mois = Math.trunc(Number(nbMois)) }
    setBusy(true)
    try {
      const r = await api<{ id: number; numero: string }>('/api/paie/attestations', { method: 'POST', body })
      setNote(t('pay.att.created', { numero: r.numero })); await refresh()
      await previewPdf(`/api/paie/attestations/${r.id}/pdf`, { title: r.numero, filename: `${r.numero}.pdf` }).catch(() => undefined)
    } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  const empOptions = (emps.data ?? []).map((e) => ({ value: e.id, label: `${e.matricule} · ${e.nom} ${e.prenom ?? ''}`.trim() }))
  const cols: Col<Attestation>[] = [
    { id: 'numero', header: t('pay.att.numero'), accessor: (a) => a.numero, cell: (a) => <span className={a.annulee ? 'text-muted line-through' : 'font-medium'}>{a.numero}</span> },
    { id: 'type', header: t('pay.att.type'), accessor: (a) => a.type, cell: (a) => t(`pay.att.t.${a.type}`, { defaultValue: a.type }) },
    { id: 'emp', header: t('pay.col.employee'), accessor: (a) => a.employe_nom ?? '' },
    { id: 'date', header: t('pay.att.date'), accessor: (a) => a.date_emission, cell: (a) => fmtDate(a.date_emission) },
    { id: 'statut', header: t('pay.col.status'), accessor: (a) => (a.annulee ? t('pay.att.cancelled') : t('pay.att.valid')) },
    { id: 'act', header: t('pay.col.actions'), accessor: () => '', sortable: false, cell: (a) => (
      <span className="flex gap-1">
        <button type="button" className={linkBtn} onClick={() => pdf(a)}>{t('pay.pdf')}</button>
        {chief && !a.annulee && <button type="button" className="rounded px-2 py-1 text-sm text-danger hover:bg-danger-bg" onClick={() => setCancel(a)}>{t('common.cancel')}</button>}
      </span>
    ) },
  ]
  return (
    <div>
      <Panel title={t('pay.att.new')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('pay.att.type')} htmlFor="att-type"><SmartSelect id="att-type" options={TYPES_ATTESTATION.map((x) => ({ value: x, label: t(`pay.att.t.${x}`) }))} value={type} onChange={(v) => setType(v === null ? 'ATTESTATION_TRAVAIL' : String(v))} /></Field>
          <Field label={t('pay.col.employee')} htmlFor="att-emp"><SmartSelect id="att-emp" options={empOptions} value={emp} clearable loading={emps.isLoading} onChange={(v) => setEmp(v === null ? null : Number(v))} /></Field>
          <Field label={t('pay.att.objet')} htmlFor="att-objet" className="sm:col-span-2"><input id="att-objet" value={objet} onChange={(e) => setObjet(e.target.value)} className={inputCls} placeholder={t('pay.att.objetHint')} /></Field>
          {type === 'ATTESTATION_TRAVAIL' && <label className="flex items-center gap-2"><input type="checkbox" checked={contrat} onChange={(e) => setContrat(e.target.checked)} />{t('pay.att.mentionContrat')}</label>}
          {type === 'ATTESTATION_SALAIRE' && (
            <>
              <Field label={t('pay.att.mode')} htmlFor="att-mode"><SmartSelect id="att-mode" options={['MOYENNE', 'BASE'].map((x) => ({ value: x, label: t(`pay.att.mode.${x}`) }))} value={mode} onChange={(v) => setMode(v === null ? 'MOYENNE' : String(v))} /></Field>
              {mode === 'MOYENNE' && <Field label={t('pay.att.nbMois')} htmlFor="att-nb"><input id="att-nb" inputMode="numeric" value={nbMois} onChange={(e) => setNbMois(e.target.value)} className={inputCls} placeholder={t('pay.att.nbMoisHint')} /></Field>}
            </>
          )}
        </div>
        {type === 'CERTIFICAT_TRAVAIL' && <p className="text-sm text-muted">{t('pay.att.certHint')}</p>}
        <button type="button" onClick={issue} disabled={busy} className={btnPrimary}>{t('pay.att.issue')}</button>
      </Panel>
      {note && <p role="status" className={`${okCls} mb-3`}>{note}</p>}
      {err && <p role="alert" className={`${alertCls} mb-3`}>{err}</p>}
      {cancel && <CancelPanel title={t('pay.att.cancelTitle', { numero: cancel.numero })} onClose={() => setCancel(null)}
        onConfirm={async (motif) => { await api(`/api/paie/attestations/${cancel.id}/annuler`, { method: 'POST', body: { motif } }); setCancel(null); await refresh() }} />}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : (
        <DataTable id="pay-attestations" rows={data?.attestations ?? []} columns={cols} getRowId={(a) => a.id} loading={isLoading} exportName="attestations" empty={{ text: t('pay.att.empty') }} />
      )}
    </div>
  )
}
