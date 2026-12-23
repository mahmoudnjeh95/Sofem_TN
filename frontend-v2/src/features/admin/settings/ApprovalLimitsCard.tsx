import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { Flash } from '../../../components/Flash'
import { api } from '../../../lib/api'

type Limits = { limits: { role: string; document_type: string; max_amount: number | string | null }[]; enforced: Record<string, string[]> }

/** Settings: above which amount an invoice needs somebody else's approval. Empty = no limit. */
export function ApprovalLimitsCard({ admin }: { admin: boolean }) {
  const { t } = useT()
  const qc = useQueryClient()
  const { data, error } = useQuery({ queryKey: ['approval-limits'], queryFn: () => api<Limits>('/api/authz/approval-limits') })
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const roles = data?.enforced?.FACTURE ?? []
  const stored = (role: string) => {
    const v = data?.limits.find((l) => l.role === role && l.document_type === 'FACTURE')?.max_amount
    return v === null || v === undefined ? '' : String(Number(v)).replace('.', ',')
  }
  const parse = (v: string) => { const s = v.replace(/[\s\u202f\u00a0]/g, '').replace(',', '.'); return s === '' ? null : Number(s) }
  const changed = roles.filter((r) => r in edits && edits[r].trim() !== stored(r))
  const bad = changed.some((r) => { const n = parse(edits[r]); return n !== null && !(n >= 0) })
  const save = useMutation({
    mutationFn: () => api('/api/authz/approval-limits', { method: 'PUT', body: { limits: changed.map((role) => ({ role, document_type: 'FACTURE', max_amount: parse(edits[role]) })) } }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['approval-limits'] }); setEdits({}); setMsg({ ok: true, text: t('lim.saved') }) },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })
  if (error || !roles.length) return null
  return (
    <section className="rounded-xl border border-line bg-surface p-5" aria-label={t('lim.title')}>
      <h2 className="text-lg font-semibold">{t('lim.title')}</h2>
      <p className="mb-4 text-sm text-muted">{t('lim.desc')}</p>
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (bad) setMsg({ ok: false, text: t('lim.bad') }); else if (changed.length) { setMsg(null); save.mutate() } }}>
        <div className="grid gap-4 sm:grid-cols-3">
          {roles.map((r) => (
            <Field key={r} label={t('lim.role', { role: t(`usr.role.${r}`) })} htmlFor={`lim-${r}`}>
              <input id={`lim-${r}`} inputMode="decimal" value={edits[r] ?? stored(r)} disabled={!admin} placeholder={t('lim.none')} onChange={(e) => setEdits({ ...edits, [r]: e.target.value })} className={`${inputCls} num`} />
            </Field>
          ))}
        </div>
        {admin && <button type="submit" disabled={!changed.length || save.isPending} className="mt-4 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{t('lim.save')}</button>}
      </form>
      <Flash text={msg?.text} error={msg?.ok === false} className="mt-4" />
    </section>
  )
}
