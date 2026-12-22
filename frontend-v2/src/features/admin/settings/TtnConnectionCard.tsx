import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PlugZap, Trash2 } from 'lucide-react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { api } from '../../../lib/api'
import { fmtDate } from '../../../lib/format'
import { useConfirm } from '../../../components/confirmContext'

// GET /api/efacture/ttn: never carries the password.
export type TtnStatus = {
  configure: boolean
  environnement?: 'TEST' | 'PRODUCTION'
  url?: string
  login?: string
  matricule?: string | null
  modifie_le?: string
  modifie_par_nom?: string | null
}
const PRODUCTION_URL = 'http://elfatoura.tradenet.com.tn/ElfatouraServices/EfactService'

/** Paramètres › Connexion TTN: the El Fatoora web-service access TTN gives at subscription (administrators). */
export function TtnConnectionCard({ admin }: { admin: boolean }) {
  const { t } = useT()
  const ask = useConfirm()
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ['efacture-ttn'], queryFn: () => api<TtnStatus>('/api/efacture/ttn') })
  const [form, setForm] = useState<{ environnement: 'TEST' | 'PRODUCTION'; url: string; login: string; mot_de_passe: string; matricule: string } | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['efacture-ttn'] }), qc.invalidateQueries({ queryKey: ['efacture'] })])
  const save = useMutation({
    mutationFn: (f: NonNullable<typeof form>) => api<TtnStatus>('/api/efacture/ttn', {
      method: 'PUT', body: { ...f, url: f.url.trim(), mot_de_passe: f.mot_de_passe || null, matricule: f.matricule.trim() || null },
    }),
    onSuccess: async () => { await refresh(); setForm(null); setMsg({ ok: true, text: t('ttn.saved') }) },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })
  const test = useMutation({
    mutationFn: () => api<{ ok: boolean; message: string }>('/api/efacture/ttn/tester', { method: 'POST', body: {} }),
    onSuccess: (r) => setMsg({ ok: r.ok, text: r.message }),
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })
  const remove = useMutation({
    mutationFn: () => api('/api/efacture/ttn', { method: 'DELETE' }),
    onSuccess: async () => { await refresh(); setMsg({ ok: true, text: t('ttn.removed') }) },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })

  const c = data?.configure ? data : null
  const edit = () => {
    setMsg(null)
    setForm({ environnement: c?.environnement ?? 'TEST', url: c?.url ?? '', login: c?.login ?? '', mot_de_passe: '', matricule: c?.matricule ?? '' })
  }
  const shown = form ?? (admin && !c && !isLoading && !error ? { environnement: 'TEST' as const, url: '', login: '', mot_de_passe: '', matricule: '' } : null)
  const set = (k: keyof NonNullable<typeof form>, v: string) => setForm({ ...(shown as NonNullable<typeof form>), [k]: v })

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setMsg(null)
    if (shown) save.mutate(shown)
  }

  return (
    <section data-testid="ttn-card" className="rounded-xl border border-line bg-surface p-5">
      <h2 className="text-lg font-semibold">{t('ttn.title')}</h2>
      <p className="mb-4 text-sm text-muted">{t('ttn.desc')}</p>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mb-4 rounded-md px-4 py-3 ${msg.ok ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>{msg.text}</p>}
      {error ? <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{(error as Error).message}</p>
        : isLoading ? <p className="text-muted">{t('common.loading')}</p>
          : c && !form ? (
            <div className="space-y-3">
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                <div><dt className="text-muted">{t('ttn.env')}</dt><dd data-testid="ttn-env" className="font-medium">{t(`ttn.env.${c.environnement}`)}</dd></div>
                <div><dt className="text-muted">{t('ttn.login')}</dt><dd>{c.login}</dd></div>
                <div className="sm:col-span-2"><dt className="text-muted">{t('ttn.url')}</dt><dd className="font-mono text-xs break-all">{c.url}</dd></div>
                <div><dt className="text-muted">{t('ttn.matricule')}</dt><dd>{c.matricule || t('ttn.matriculeCompany')}</dd></div>
                <div><dt className="text-muted">{t('ttn.updated')}</dt><dd>{fmtDate(c.modifie_le)}{c.modifie_par_nom ? ` · ${c.modifie_par_nom}` : ''}</dd></div>
              </dl>
              {admin && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" disabled={test.isPending} onClick={() => { setMsg(null); test.mutate() }} className="inline-flex items-center gap-2 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60"><PlugZap size={16} aria-hidden />{test.isPending ? t('ttn.testing') : t('ttn.test')}</button>
                  <button type="button" onClick={edit} className="rounded-md border border-line px-3 py-2 text-sm font-medium hover:bg-surface-3">{t('ttn.edit')}</button>
                  <button type="button" disabled={remove.isPending} onClick={async () => { if (await ask({ message: t('ttn.removeConfirm'), confirmLabel: t('ttn.remove') })) remove.mutate() }} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium text-danger hover:bg-danger-bg disabled:opacity-60"><Trash2 size={16} aria-hidden />{t('ttn.remove')}</button>
                </div>
              )}
            </div>
          ) : !c ? (
            <p data-testid="ttn-none" className="rounded-md bg-info-bg px-4 py-3 text-info">{t('ttn.none')}</p>
          ) : null}
      {!admin && !c && !isLoading && <p className="mt-3 text-sm text-muted">{t('ttn.adminOnly')}</p>}
      {admin && shown && (
        <form onSubmit={submit} noValidate className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
          <Field label={t('ttn.env')} htmlFor="ttn-env">
            <select id="ttn-env" value={shown.environnement} onChange={(e) => set('environnement', e.target.value)} className={inputCls}>
              <option value="TEST">{t('ttn.env.TEST')}</option>
              <option value="PRODUCTION">{t('ttn.env.PRODUCTION')}</option>
            </select>
          </Field>
          <Field label={t('ttn.url')} htmlFor="ttn-url">
            <input id="ttn-url" type="url" value={shown.url} placeholder={shown.environnement === 'PRODUCTION' ? PRODUCTION_URL : t('ttn.urlTestPh')} onChange={(e) => set('url', e.target.value)} className={inputCls} />
            <p className="mt-1 text-xs text-muted">{t(shown.environnement === 'PRODUCTION' ? 'ttn.urlProdHint' : 'ttn.urlTestHint')}</p>
          </Field>
          <Field label={t('ttn.login')} htmlFor="ttn-login">
            <input id="ttn-login" type="text" autoComplete="off" value={shown.login} onChange={(e) => set('login', e.target.value)} className={inputCls} />
          </Field>
          <Field label={t('ttn.password')} htmlFor="ttn-password">
            <input id="ttn-password" type="password" autoComplete="new-password" value={shown.mot_de_passe} placeholder={c ? t('ttn.passwordKeep') : ''} onChange={(e) => set('mot_de_passe', e.target.value)} className={inputCls} />
          </Field>
          <Field label={t('ttn.matricule')} htmlFor="ttn-mf">
            <input id="ttn-mf" type="text" value={shown.matricule} placeholder={t('ttn.matriculeCompany')} onChange={(e) => set('matricule', e.target.value)} className={inputCls} />
          </Field>
          <div className="flex flex-wrap items-end gap-2">
            <button type="submit" disabled={save.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{save.isPending ? t('common.saving') : t('ttn.save')}</button>
            {form && c && <button type="button" onClick={() => setForm(null)} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>}
          </div>
        </form>
      )}
    </section>
  )
}
