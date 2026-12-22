import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ShieldCheck, Trash2, Upload } from 'lucide-react'
import { useT } from '../../../i18n'
import { Field, inputCls } from '../../../components/Field'
import { api, apiForm } from '../../../lib/api'
import { fmtDate } from '../../../lib/format'
import { useConfirm } from '../../../components/confirmContext'

// GET /api/efacture/certificat: never carries the file or the password.
export type CertStatus = {
  configure: boolean
  titulaire?: string
  emetteur?: string
  numero_serie?: string
  valide_du?: string
  valide_au?: string
  role_signataire?: string
  importe_le?: string
  importe_par_nom?: string | null
  probleme?: string | null
}

const DAY = 86_400_000

/** Paramètres › E-Facture signature: import the .p12/.pfx that signs TEIF files (administrators). */
export function SigningCertificateCard({ admin }: { admin: boolean }) {
  const { t } = useT()
  const ask = useConfirm()
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ['efacture-certificat'], queryFn: () => api<CertStatus>('/api/efacture/certificat') })
  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  const [role, setRole] = useState('')
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [now] = useState(() => Date.now())

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['efacture-certificat'] }), qc.invalidateQueries({ queryKey: ['efacture'] })])
  const upload = useMutation({
    mutationFn: () => {
      const form = new FormData()
      form.append('fichier', file as File)
      form.append('mot_de_passe', password)
      form.append('role', role.trim() || data?.role_signataire || 'CEO')
      return apiForm<CertStatus>('/api/efacture/certificat', form)
    },
    onSuccess: async () => {
      await refresh()
      setFile(null); setPassword(''); setOpen(false)
      setMsg({ ok: true, text: t('cert.imported') })
    },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })
  const remove = useMutation({
    mutationFn: () => api('/api/efacture/certificat', { method: 'DELETE' }),
    onSuccess: async () => { await refresh(); setMsg({ ok: true, text: t('cert.removed') }) },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })

  const c = data?.configure ? data : null
  const daysLeft = c?.valide_au ? Math.floor((new Date(c.valide_au).getTime() - now) / DAY) : null
  const showForm = admin && !error && !isLoading && (!c || open)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setMsg(null)
    if (!file) return setMsg({ ok: false, text: t('cert.fileRequired') })
    upload.mutate()
  }

  return (
    <section data-testid="cert-card" className="rounded-xl border border-line bg-surface p-5">
      <h2 className="text-lg font-semibold">{t('cert.title')}</h2>
      <p className="mb-4 text-sm text-muted">{t('cert.desc')}</p>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mb-4 rounded-md px-4 py-3 ${msg.ok ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>{msg.text}</p>}
      {error ? <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{(error as Error).message}</p> : isLoading ? <p className="text-muted">{t('common.loading')}</p> : c ? (
        <div className="space-y-3">
          {c.probleme ? (
            <p role="alert" className="flex items-start gap-2 rounded-md bg-danger-bg px-4 py-3 text-danger"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />{c.probleme}</p>
          ) : (
            <p className="flex items-center gap-2 font-medium text-success"><ShieldCheck size={16} aria-hidden />{t('cert.active')}</p>
          )}
          {!c.probleme && daysLeft !== null && daysLeft <= 30 && (
            <p role="alert" className="rounded-md bg-warning-bg px-4 py-3 text-warning">{t('cert.expiresSoon', { count: Math.max(daysLeft, 0) })}</p>
          )}
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div><dt className="text-muted">{t('cert.holder')}</dt><dd data-testid="cert-holder" className="font-medium break-words">{c.titulaire}</dd></div>
            <div><dt className="text-muted">{t('cert.issuer')}</dt><dd className="break-words">{c.emetteur}</dd></div>
            <div><dt className="text-muted">{t('cert.validity')}</dt><dd>{fmtDate(c.valide_du)} → <span data-testid="cert-until">{fmtDate(c.valide_au)}</span></dd></div>
            <div><dt className="text-muted">{t('cert.serial')}</dt><dd className="font-mono break-all">{c.numero_serie}</dd></div>
            <div><dt className="text-muted">{t('cert.role')}</dt><dd>{c.role_signataire}</dd></div>
            <div><dt className="text-muted">{t('cert.importedBy')}</dt><dd>{fmtDate(c.importe_le)}{c.importe_par_nom ? ` · ${c.importe_par_nom}` : ''}</dd></div>
          </dl>
          {admin && !open && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => { setOpen(true); setMsg(null); setRole(c.role_signataire ?? '') }} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium hover:bg-surface-3"><Upload size={16} aria-hidden />{t('cert.replace')}</button>
              <button type="button" disabled={remove.isPending} onClick={async () => { if (await ask({ message: t('cert.removeConfirm'), confirmLabel: t('cert.remove') })) remove.mutate() }} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium text-danger hover:bg-danger-bg disabled:opacity-60"><Trash2 size={16} aria-hidden />{t('cert.remove')}</button>
            </div>
          )}
        </div>
      ) : (
        <p data-testid="cert-none" className="rounded-md bg-info-bg px-4 py-3 text-info">{t('cert.none')}</p>
      )}
      {!admin && !c && <p className="mt-3 text-sm text-muted">{t('cert.adminOnly')}</p>}
      {showForm && (
        <form onSubmit={submit} noValidate className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
          <Field label={t('cert.file')} htmlFor="cert-file" className="sm:col-span-2">
            <input id="cert-file" type="file" accept=".p12,.pfx,application/x-pkcs12" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm" />
            <p className="mt-1 text-xs text-muted">{t('cert.fileHint')}</p>
          </Field>
          <Field label={t('cert.password')} htmlFor="cert-password">
            <input id="cert-password" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
          </Field>
          <Field label={t('cert.role')} htmlFor="cert-role">
            <input id="cert-role" type="text" maxLength={100} placeholder="CEO" value={role} onChange={(e) => setRole(e.target.value)} className={inputCls} />
            <p className="mt-1 text-xs text-muted">{t('cert.roleHint')}</p>
          </Field>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" disabled={upload.isPending} className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60"><Upload size={16} aria-hidden />{upload.isPending ? t('cert.importing') : t('cert.import')}</button>
            {c && <button type="button" onClick={() => { setOpen(false); setFile(null); setPassword('') }} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3">{t('common.cancel')}</button>}
          </div>
        </form>
      )}
    </section>
  )
}
