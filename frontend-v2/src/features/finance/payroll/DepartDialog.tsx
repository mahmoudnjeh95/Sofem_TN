import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { DateInput } from '../../../components/DateInput'
import { Field, inputCls } from '../../../components/Field'
import { SmartSelect } from '../../../components/smart-select'
import { api } from '../../../lib/api'
import { fmtDate } from '../../../lib/format'
import { isoToday } from '../../../lib/dates'
import type { Employe } from './api'
import { alertCls } from './Panels'

type Result = { cloture: boolean; comptes_fermes: string[]; a_faire: string[] }

/** One step for a departure: exit date and reason, record, operator and login closed together. */
export function DepartDialog({ emp, motifs, onClose, onDone }: { emp: Employe; motifs: { value: string; label: string }[]; onClose: () => void; onDone: (text: string, todo: string) => void }) {
  const { t } = useT()
  const name = `${emp.nom} ${emp.prenom ?? ''}`.trim()
  const [day, setDay] = useState((emp.date_sortie ?? '').slice(0, 10) || isoToday())
  const [motif, setMotif] = useState(emp.motif_sortie ?? '')
  const [err, setErr] = useState('')
  const send = useMutation({
    mutationFn: () => api<Result>(`/api/paie/employes/${emp.id}/depart`, { method: 'POST', body: { date_sortie: day, motif_sortie: motif } }),
    onSuccess: (r) => onDone([t(r.cloture ? 'pay.dep.done' : 'pay.dep.planned', { name, date: fmtDate(day) }), r.comptes_fermes.length ? t('pay.dep.login', { login: r.comptes_fermes.join(', ') }) : ''].filter(Boolean).join(' '), r.a_faire.join(' · ')),
    onError: (e) => setErr((e as Error).message),
  })
  return (
    <ConfirmDialog open tone="danger" title={t('pay.dep.title', { name })} message={t(day > isoToday() ? 'pay.dep.askLater' : 'pay.dep.ask')} confirmLabel={t('pay.dep.confirm')}
      confirmDisabled={!day || !motif || send.isPending} onCancel={onClose} onConfirm={() => { setErr(''); send.mutate() }}>
      <div className="space-y-3">
        <Field required label={t('pay.dep.lastDay')} htmlFor="dep-date"><DateInput id="dep-date" value={day} onChange={(e) => setDay(e.target.value)} className={inputCls} /></Field>
        <Field required label={t('pay.emp.motifSortie')} htmlFor="dep-motif"><SmartSelect id="dep-motif" options={motifs} value={motif || null} onChange={(v) => setMotif(v === null ? '' : String(v))} /></Field>
        {err && <p role="alert" className={alertCls}>{err}</p>}
      </div>
    </ConfirmDialog>
  )
}
