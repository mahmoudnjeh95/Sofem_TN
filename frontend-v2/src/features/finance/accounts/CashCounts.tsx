import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { DataTable, type Col } from '../../../components/data-table'
import { Field, inputCls } from '../../../components/Field'
import { QueryError } from '../../../components/QueryState'
import { api } from '../../../lib/api'
import { BILLETS, fmtDay, isSameAmount, r3, refreshAccounts, tnd, useArretes, type Arrete, type Compte } from './api'

/** Cash count (arrêté de caisse) of a cash desk: notes and coins, counted total, difference and reason. */
export function CashCounts({ compte }: { compte: Compte }) {
  const { t, i18n } = useT()
  const lang = i18n.language
  const qc = useQueryClient()
  const arr = useArretes(compte.id)
  const [billets, setBillets] = useState<Record<string, string>>({})
  const [total, setTotal] = useState('')
  const [just, setJust] = useState('')
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')

  const theo = Number(compte.solde)
  const sumOf = (b: Record<string, string>) => r3(BILLETS.reduce((s, d) => s + Number(d) * (parseInt(b[d] ?? '', 10) || 0), 0))
  const onBillet = (d: string, v: string) => {
    const next = { ...billets, [d]: v }
    setBillets(next)
    setTotal(sumOf(next).toFixed(3))
  }
  const counted = total === '' ? null : Number(total)
  const ecart = counted === null ? 0 : r3(counted - theo)
  const gap = !isSameAmount(ecart, 0)

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<{ numero: string; ecart: number }>('/api/tresorerie/arretes', { method: 'POST', body }),
    onSuccess: (r) => {
      refreshAccounts(qc)
      setDone(t('acct.cc.done', { numero: r.numero, amount: tnd(r.ecart, lang) }))
      setBillets({}); setTotal(''); setJust('')
    },
  })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr(''); setDone('')
    if (counted === null || counted < 0) return setErr(t('acct.cc.totalRequired'))
    if (gap && just.trim().length < 3) return setErr(t('acct.cc.justRequired'))
    const bill = Object.fromEntries(BILLETS.filter((d) => (parseInt(billets[d] ?? '', 10) || 0) > 0).map((d) => [d, parseInt(billets[d], 10)]))
    const body = { compte_id: compte.id, montant_compte: counted, billetage: Object.keys(bill).length ? bill : null, justification: just.trim() || null }
    try { await save.mutateAsync(body) } catch (x) { setErr((x as Error).message) }
  }

  const cols: Col<Arrete>[] = [
    { id: 'numero', header: t('acct.cc.colNumero'), accessor: (a) => a.numero, cell: (a) => <span className="num">{a.numero}</span> },
    { id: 'date', header: t('acct.cc.colDate'), accessor: (a) => a.date_arrete, cell: (a) => fmtDay(a.date_arrete) },
    { id: 'theo', header: t('acct.cc.colTheo'), numeric: true, accessor: (a) => Number(a.solde_theorique), cell: (a) => tnd(a.solde_theorique, lang) },
    { id: 'compte', header: t('acct.cc.colCounted'), numeric: true, accessor: (a) => Number(a.montant_compte), cell: (a) => tnd(a.montant_compte, lang) },
    { id: 'ecart', header: t('acct.cc.colGap'), numeric: true, accessor: (a) => Number(a.ecart), cell: (a) => (
      <span className={isSameAmount(a.ecart, 0) ? 'text-success' : 'font-semibold text-danger'}>{tnd(a.ecart, lang)}</span>
    ) },
    { id: 'justification', header: t('acct.cc.colJust'), accessor: (a) => a.justification },
  ]

  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="space-y-4 rounded-xl border border-line bg-surface-2 p-4" noValidate>
        <p className="text-sm">{t('acct.cc.theoretical', { amount: tnd(theo, lang) })}</p>
        <p className="text-sm text-muted">{t('acct.cc.billets')}</p>
        <div className="flex flex-wrap gap-2">
          {BILLETS.map((d) => (
            <label key={d} className="flex flex-col items-center gap-1 text-xs text-muted">
              {t('acct.cc.unit', { v: d })}
              <input type="number" min="0" step="1" value={billets[d] ?? ''} onChange={(e) => onBillet(d, e.target.value)} className={`${inputCls} num w-20 px-2 py-1 text-center`} />
            </label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('acct.cc.total')} htmlFor="acct-cc-total">
            <input id="acct-cc-total" type="number" step="0.001" value={total} onChange={(e) => setTotal(e.target.value)} className={`${inputCls} num`} />
          </Field>
          <Field label={t('acct.cc.justification')} htmlFor="acct-cc-just">
            <input id="acct-cc-just" value={just} onChange={(e) => setJust(e.target.value)} className={inputCls} />
          </Field>
        </div>
        <p className={`text-sm ${gap ? 'font-semibold text-danger' : 'text-success'}`}>
          {counted === null ? '' : gap ? t('acct.cc.gap', { amount: tnd(ecart, lang) }) : t('acct.cc.noGap')}
        </p>
        {err && <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
        {done && <p role="status" className="rounded-md bg-success-bg px-3 py-2 text-success">{done}</p>}
        <button type="submit" disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('acct.cc.submit')}</button>
      </form>

      {arr.error ? <QueryError error={arr.error} onRetry={() => arr.refetch()} /> : (
        <DataTable id="acct-counts" rows={arr.data ?? []} columns={cols} getRowId={(a) => a.id} loading={arr.isLoading} exportName={`arretes-${compte.code}`} />
      )}
    </div>
  )
}
