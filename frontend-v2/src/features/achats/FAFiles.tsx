import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Paperclip, Trash2 } from 'lucide-react'
import { useT } from '../../i18n'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { api, getSession, openDocument } from '../../lib/api'
import { fmtDate } from '../../lib/format'
import { SCAN_ACCEPT, scanBody } from '../../lib/scan'

type FAFile = { id: number; filename: string; file_size?: number | null; uploaded_at?: string | null }

/** The supplier's paper invoice, scanned or photographed, kept with the booked one. */
export function FAFiles({ id }: { id: number }) {
  const { t } = useT()
  const qc = useQueryClient()
  const base = `/api/achats/fa/${id}/files`
  const { data: files = [] } = useQuery({ queryKey: ['fa', id, 'files'], queryFn: () => api<FAFile[]>(base), retry: false })
  const [err, setErr] = useState('')
  const [asking, setAsking] = useState<FAFile | null>(null)
  const canDelete = ['ADMIN', 'MANAGER', 'FINANCE'].includes((getSession()?.role ?? '').toUpperCase())
  const opts = { onSuccess: () => { setErr(''); void qc.invalidateQueries({ queryKey: ['fa'] }) }, onError: (e: Error) => setErr(e.message) }
  const add = useMutation({ mutationFn: async (list: File[]) => { for (const f of list) await api(base, { method: 'POST', body: await scanBody(f) }) }, ...opts })
  const del = useMutation({ mutationFn: (f: FAFile) => api(`${base}/${f.id}`, { method: 'DELETE' }), ...opts })
  return (
    <section aria-label={t('pinv.files')} className="mt-4 rounded-xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{t('pinv.files')}</h2>
        <label className={`inline-flex cursor-pointer items-center gap-2 rounded-md border border-line px-3 py-1.5 font-medium focus-within:border-accent hover:border-accent ${add.isPending ? 'opacity-60' : ''}`}>
          <Paperclip size={16} aria-hidden />{add.isPending ? t('common.saving') : t('pinv.files.add')}
          <input type="file" multiple accept={SCAN_ACCEPT} disabled={add.isPending} className="sr-only" onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; if (l.length) add.mutate(l) }} />
        </label>
      </div>
      {err && <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{err}</p>}
      {files.length === 0 ? <p className="mt-2 text-sm text-muted">{t('pinv.files.none')}</p> : (
        <ul className="mt-2">{files.map((f) => (
          <li key={f.id} className="flex items-center gap-3 border-t border-line py-2">
            <button type="button" className="min-w-0 flex-1 truncate text-start text-accent hover:underline" onClick={() => { setErr(''); openDocument(`${base}/${f.id}`).catch((x: Error) => setErr(x.message)) }}>{f.filename}</button>
            <span className="num text-sm text-muted">{fmtDate(f.uploaded_at)}</span>
            {canDelete && <button type="button" aria-label={t('pinv.files.remove', { name: f.filename })} onClick={() => setAsking(f)} className="rounded-md p-1.5 text-danger hover:bg-danger-bg"><Trash2 size={16} aria-hidden /></button>}
          </li>))}</ul>
      )}
      <ConfirmDialog open={!!asking} title={t('pinv.files.removeTitle')} message={asking?.filename ?? ''} confirmLabel={t('pinv.files.removeOk')} onCancel={() => setAsking(null)} onConfirm={() => { if (asking) del.mutate(asking); setAsking(null) }} />
    </section>
  )
}
