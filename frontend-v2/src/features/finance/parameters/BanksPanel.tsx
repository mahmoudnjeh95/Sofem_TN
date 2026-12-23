import { Flash } from '../../../components/Flash'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useT } from '../../../i18n'
import { api } from '../../../lib/api'
import { Drawer } from '../../../components/Drawer'
import { Field, inputCls } from '../../../components/Field'
import { QueryError } from '../../../components/QueryState'
import { useBanques, type Banque } from '../payroll/api'
import { alertCls, btn, btnPrimary } from '../payroll/Panels'

const badge = 'inline-flex items-center gap-1 rounded-full bg-warning-bg px-2 py-0.5 text-xs font-semibold text-warning'
type Form = { code: string; nom: string; bic: string; code_rib: string; format_virement: string; actif: boolean; a_confirmer: boolean }

/** Paramètres financiers › Banques (user decision 2): the banks behind every bank drop-down, with the RIB bank code
 *  (first two digits of a Tunisian RIB), the BIC and the bulk-transfer file format. ADMIN + FINANCE edit. */
export function BanksPanel({ canEdit }: { canEdit: boolean }) {
  const { t } = useT()
  const qc = useQueryClient()
  const q = useBanques()
  const [edit, setEdit] = useState<Banque | 'new' | null>(null)
  const [note, setNote] = useState('')
  if (q.error) return <QueryError error={q.error} onRetry={() => q.refetch()} />
  const rows = q.data?.banques ?? []
  const formats = q.data?.formats ?? []
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">{t('fp.bank.hint')}</p>
        {canEdit && <button type="button" className={`${btnPrimary} inline-flex items-center gap-2`} onClick={() => setEdit('new')}><Plus size={16} aria-hidden />{t('fp.bank.new')}</button>}
      </div>
      <Flash text={note} className="mb-3" />
      <div className="overflow-x-auto rounded-xl border border-line max-sm:px-3">
        <table className="stack-phone w-full text-sm">
          <thead className="bg-surface-2 text-left text-muted">
            <tr><th className="px-3 py-2">{t('fp.bank.code')}</th><th className="px-3 py-2">{t('fp.bank.nom')}</th><th className="px-3 py-2">{t('fp.bank.codeRib')}</th><th className="px-3 py-2">{t('fp.bank.bic')}</th><th className="px-3 py-2">{t('fp.bank.format')}</th><th className="px-3 py-2">{t('fp.bank.status')}</th><th className="px-3 py-2" /></tr>
          </thead>
          <tbody>
            {q.isLoading && <tr><td colSpan={7} className="px-3 py-4 text-muted">…</td></tr>}
            {rows.map((b) => (
              <tr key={b.id} className={`border-t border-line ${b.actif ? '' : 'text-muted'}`}>
                <td className="px-3 py-2 font-medium">{b.code}</td>
                <td className="px-3 py-2">{b.nom} {b.a_confirmer && <span className={badge}>{t('fp.toConfirm')}</span>}</td>
                <td className="num px-3 py-2">{b.code_rib ?? '—'}</td>
                <td className="px-3 py-2">{b.bic ?? '—'}</td>
                <td className="px-3 py-2 text-xs">{formats.find((f) => f.code === b.format_virement)?.libelle ?? b.format_virement}</td>
                <td className="px-3 py-2">{b.actif ? t('fp.bank.active') : t('fp.bank.inactive')}</td>
                <td className="px-3 py-2 text-right">{canEdit && <button type="button" className="rounded p-1.5 text-muted hover:bg-surface-3 hover:text-fg" aria-label={t('fp.bank.edit', { code: b.code })} title={t('fp.bank.edit', { code: b.code })} onClick={() => setEdit(b)}><Pencil size={16} aria-hidden /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && <BankDrawer b={edit === 'new' ? null : edit} formats={formats} onClose={() => setEdit(null)}
        onSaved={async (msg) => { setEdit(null); setNote(msg); await qc.invalidateQueries({ queryKey: ['banques'] }) }} />}
    </div>
  )
}

function BankDrawer({ b, formats, onClose, onSaved }: { b: Banque | null; formats: { code: string; libelle: string }[]; onClose: () => void; onSaved: (msg: string) => void }) {
  const { t } = useT()
  const [f, setF] = useState<Form>({ code: b?.code ?? '', nom: b?.nom ?? '', bic: b?.bic ?? '', code_rib: b?.code_rib ?? '', format_virement: b?.format_virement ?? 'GENERIC_CSV', actif: b?.actif ?? true, a_confirmer: b?.a_confirmer ?? false })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }))
  const save = async () => {
    setErr(''); setBusy(true)
    try {
      const body = { ...f, bic: f.bic.trim() || null, code_rib: f.code_rib.trim() || null }
      await api(b ? `/api/parametres-financiers/banques/${b.id}` : '/api/parametres-financiers/banques', { method: b ? 'PUT' : 'POST', body })
      onSaved(t('fp.bank.saved', { code: f.code.toUpperCase() }))
    } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <Drawer open onOpenChange={(o) => { if (!o) onClose() }} title={b ? t('fp.bank.edit', { code: b.code }) : t('fp.bank.new')}
      footer={<div className="flex gap-2"><button type="button" onClick={save} disabled={busy || !f.code.trim() || !f.nom.trim()} className={btnPrimary}>{t('fp.bank.save')}</button><button type="button" onClick={onClose} className={btn}>{t('fp.close')}</button></div>}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label={t('fp.bank.code')} htmlFor="bk-code"><input id="bk-code" value={f.code} onChange={(e) => set('code', e.target.value)} className={inputCls} /></Field>
        <Field label={t('fp.bank.nom')} htmlFor="bk-nom"><input id="bk-nom" value={f.nom} onChange={(e) => set('nom', e.target.value)} className={inputCls} /></Field>
        <Field label={t('fp.bank.codeRib')} htmlFor="bk-rib"><input id="bk-rib" value={f.code_rib} inputMode="numeric" maxLength={2} onChange={(e) => set('code_rib', e.target.value)} className={`${inputCls} w-24`} /></Field>
        <Field label={t('fp.bank.bic')} htmlFor="bk-bic"><input id="bk-bic" value={f.bic} maxLength={11} onChange={(e) => set('bic', e.target.value)} className={inputCls} /></Field>
        <Field label={t('fp.bank.format')} htmlFor="bk-fmt"><select id="bk-fmt" value={f.format_virement} onChange={(e) => set('format_virement', e.target.value)} className={inputCls}>{formats.map((x) => <option key={x.code} value={x.code}>{x.libelle}</option>)}</select></Field>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.actif} onChange={(e) => set('actif', e.target.checked)} />{t('fp.bank.active')}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.a_confirmer} onChange={(e) => set('a_confirmer', e.target.checked)} />{t('fp.toConfirm')}</label>
        {err && <p role="alert" className={alertCls}>{err}</p>}
      </form>
    </Drawer>
  )
}
