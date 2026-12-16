import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, Trash2, Upload } from 'lucide-react'
import { useT } from '../../../i18n'
import { api, apiForm } from '../../../lib/api'
import { previewPdf } from '../../../lib/pdfViewer'

/** Fetch the uploaded logo as an object URL (null = the original logo is used). */
async function fetchLogo(): Promise<string | null> {
  const token = localStorage.getItem('token')
  const res = await fetch('/api/settings/logo', { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Erreur ${res.status}`)
  return URL.createObjectURL(await res.blob())
}

/** Paramètres › Personnalisation des documents: logo upload and a preview of the invoice
 *  printed with the values being edited (saved or not). */
export function DocumentLookCard({ admin, pending }: { admin: boolean; pending: Record<string, unknown> }) {
  const { t } = useT()
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const logo = useQuery({ queryKey: ['settings-logo'], queryFn: fetchLogo, staleTime: Infinity })
  useEffect(() => () => { if (logo.data) URL.revokeObjectURL(logo.data) }, [logo.data])

  const upload = useMutation({
    mutationFn: (file: File) => { const form = new FormData(); form.append('fichier', file); return apiForm('/api/settings/logo', form, 'PUT') },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['settings-logo'] }); setMsg({ ok: true, text: t('set.logo.saved') }) },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })
  const remove = useMutation({
    mutationFn: () => api('/api/settings/logo', { method: 'DELETE' }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['settings-logo'] }); setMsg({ ok: true, text: t('set.logo.removed') }) },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })

  async function preview() {
    setMsg(null)
    setBusy(true)
    try {
      await previewPdf('/api/settings/apercu-facture', { body: { settings: pending }, title: t('set.previewTitle'), draft: true })
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div data-testid="doc-look" className="mt-4 grid gap-4 rounded-lg border border-line bg-surface-2 p-4 sm:col-span-2 sm:grid-cols-[auto_1fr]">
      <div className="flex size-24 items-center justify-center overflow-hidden rounded-md border border-line bg-white">
        {logo.data ? <img src={logo.data} alt={t('set.logo.custom')} className="max-h-full max-w-full object-contain" /> : <img src="/images/sofem-logo.png" alt={t('set.logo.default')} className="max-h-full max-w-full object-contain" onError={(e) => { e.currentTarget.style.display = 'none' }} />}
      </div>
      <div className="space-y-2">
        <p className="font-medium">{t('set.logo.title')} · <span className="text-muted">{logo.data ? t('set.logo.custom') : t('set.logo.default')}</span></p>
        {admin && (
          <div className="flex flex-wrap gap-2">
            <input ref={input} type="file" accept="image/png,image/jpeg" className="sr-only" aria-label={t('set.logo.upload')}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setMsg(null); upload.mutate(f) } }} />
            <button type="button" onClick={() => input.current?.click()} disabled={upload.isPending} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 hover:bg-surface-3 disabled:opacity-60"><Upload size={16} aria-hidden />{t('set.logo.upload')}</button>
            {logo.data && <button type="button" onClick={() => { setMsg(null); remove.mutate() }} disabled={remove.isPending} className="inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 text-danger hover:bg-danger-bg disabled:opacity-60"><Trash2 size={16} aria-hidden />{t('set.logo.remove')}</button>}
          </div>
        )}
        {admin && (
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button type="button" onClick={preview} disabled={busy} className="inline-flex items-center gap-2 rounded-md bg-accent px-3 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60"><Eye size={16} aria-hidden />{t('set.preview')}</button>
            <span className="text-xs text-muted">{t('set.previewHint')}</span>
          </div>
        )}
        {msg && <p role={msg.ok ? 'status' : 'alert'} className={`rounded-md px-3 py-2 text-sm ${msg.ok ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>{msg.text}</p>}
      </div>
    </div>
  )
}
