import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, LayoutTemplate, Plus, Star, Trash2 } from 'lucide-react'
import { useT } from '../../../i18n'
import { api } from '../../../lib/api'
import { previewPdf } from '../../../lib/pdfViewer'
import { useModelesDocument, type ModeleDocument } from '../../../lib/queries'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { Field, inputCls } from '../../../components/Field'
import { ColumnsPicker } from '../settings/ColumnsPicker'
import { LayoutDesigner } from './LayoutDesigner'
import { layoutError, type Layout } from './layout'
import { useConfirm } from '../../../components/confirmContext'
import { useUnsavedGuard } from '../../../lib/useDraft'

/** Look overrides a template may carry (empty = the value of Paramètres › Personnalisation). */
const TEXT_KEYS = ['facture_titre', 'facture_signature_libelle', 'facture_rib', 'pdf_pied_custom'] as const
const AREA_KEYS = ['facture_conditions', 'facture_mention_bas'] as const
const COLOR_KEYS = ['pdf_couleur_principale', 'pdf_couleur_tableau'] as const
const BOOL_KEYS = ['pdf_afficher_logo', 'facture_afficher_lettres', 'facture_afficher_bl', 'facture_afficher_signature', 'facture_afficher_qr_ttn'] as const

type Draft = { id?: number; nom: string; par_defaut: boolean; parametres: Record<string, string>; mise_en_page: Layout | null }

const btn = 'inline-flex items-center gap-2 rounded-md border border-line px-3 py-2 font-medium hover:border-accent disabled:opacity-60'
const primary = 'inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60'

const toDraft = (m: ModeleDocument): Draft => ({
  id: m.id, nom: m.nom, par_defaut: m.par_defaut, parametres: { ...(m.parametres ?? {}) },
  mise_en_page: m.mise_en_page && typeof m.mise_en_page === 'object' && Array.isArray((m.mise_en_page as Layout).blocks) ? (m.mise_en_page as Layout) : null,
})

/** Paramètres › Modèles de facture: one look (and optionally a hand-made layout) per kind of customer. */
export function InvoiceTemplatesPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const list = useModelesDocument()
  const standard = useQuery({ queryKey: ['modeles-document', 'standard'], queryFn: () => api<Layout>('/api/modeles-document/disposition-standard'), staleTime: Infinity })
  const [draft, setDraft] = useState<Draft | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [pristine, setPristine] = useState('null')
  const ask = useConfirm()
  const dirty = draft !== null && JSON.stringify(draft) !== pristine
  useUnsavedGuard(dirty, t('unsaved.text'))
  const load = (d: Draft | null) => { setDraft(d); setPristine(JSON.stringify(d)) }
  // Another template replaces the one on screen, hand-made layout included: ask when something changed.
  async function open(d: Draft) {
    if (dirty && !(await ask({ title: t('unsaved.title'), message: t('unsaved.text'), confirmLabel: t('unsaved.discard'), cancelLabel: t('unsaved.stay'), tone: 'danger' }))) return
    setMsg(null)
    load(d)
  }

  const refresh = () => qc.invalidateQueries({ queryKey: ['modeles-document'] })
  const save = useMutation({
    mutationFn: (d: Draft) => {
      const body = { nom: d.nom.trim(), par_defaut: d.par_defaut, parametres: d.parametres, mise_en_page: d.mise_en_page }
      return d.id ? api<ModeleDocument>(`/api/modeles-document/${d.id}`, { method: 'PUT', body }) : api<ModeleDocument>('/api/modeles-document', { body })
    },
    onSuccess: async (m) => { await refresh(); load(toDraft(m)); setMsg({ ok: true, text: t('tpl.saved') }) },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })
  const del = useMutation({
    mutationFn: (id: number) => api(`/api/modeles-document/${id}`, { method: 'DELETE' }),
    onSuccess: async () => { await refresh(); load(null); setMsg({ ok: true, text: t('tpl.deleted') }) },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })

  const setParam = (k: string, v: string) => setDraft((d) => {
    if (!d) return d
    const p = { ...d.parametres }
    if (v === '') delete p[k]
    else p[k] = v
    return { ...d, parametres: p }
  })

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!draft) return
    setMsg(null)
    if (!draft.nom.trim()) return setMsg({ ok: false, text: t('tpl.nameRequired') })
    for (const k of COLOR_KEYS) if (draft.parametres[k] && !/^#[0-9a-f]{6}$/i.test(draft.parametres[k])) return setMsg({ ok: false, text: t('set.colorInvalid', { label: t(`set.f.${k}`) }) })
    if (draft.mise_en_page && layoutError(draft.mise_en_page)) return setMsg({ ok: false, text: t('tpl.noTable') })
    save.mutate(draft)
  }

  async function preview(lines = 3) {
    if (!draft) return
    setMsg(null)
    setBusy(true)
    try {
      await previewPdf('/api/modeles-document/apercu', { body: { parametres: draft.parametres, mise_en_page: draft.mise_en_page, nb_lignes: lines }, title: t('tpl.previewTitle', { nom: draft.nom || '…' }), draft: true })
    } catch (x) {
      setMsg({ ok: false, text: (x as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const p = draft?.parametres ?? {}
  return (
    <div>
      <PageHeader title={t('tpl.title')} subtitle={t('tpl.subtitle')}
        actions={<button type="button" className={primary} onClick={() => void open({ nom: '', par_defaut: false, parametres: {}, mise_en_page: null })}><Plus size={16} aria-hidden />{t('tpl.new')}</button>} />
      {list.error ? <QueryError error={list.error} onRetry={() => list.refetch()} /> : (
        <div className="grid gap-6 xl:grid-cols-[16rem_minmax(0,1fr)]">
          <nav aria-label={t('tpl.list')} className="space-y-2">
            {(list.data ?? []).length === 0 && <p className="text-sm text-muted">{t('tpl.none')}</p>}
            {(list.data ?? []).map((m) => (
              <button key={m.id} type="button" onClick={() => { if (draft?.id !== m.id) void open(toDraft(m)) }}
                className={`flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-start hover:border-accent ${draft?.id === m.id ? 'border-accent bg-accent-bg' : 'border-line bg-surface'}`}>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{m.nom}</span>
                  <span className="text-xs text-muted">{t('tpl.clients', { count: m.nb_clients ?? 0 })}{m.mise_en_page ? ` · ${t('tpl.custom')}` : ''}</span>
                </span>
                {m.par_defaut && <Star size={16} className="shrink-0 text-accent" aria-label={t('tpl.default')} />}
              </button>
            ))}
          </nav>

          {!draft ? <p className="text-muted">{t('tpl.pick')}</p> : (
            <form onSubmit={submit} noValidate className="space-y-6">
              {msg && <p role={msg.ok ? 'status' : 'alert'} className={`rounded-md px-4 py-3 ${msg.ok ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>{msg.text}</p>}
              <section className="rounded-xl border border-line bg-surface p-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t('tpl.name')} htmlFor="tpl-nom"><input id="tpl-nom" maxLength={100} value={draft.nom} onChange={(e) => setDraft({ ...draft, nom: e.target.value })} className={inputCls} /></Field>
                  <label className="flex items-center gap-2 self-end pb-2"><input type="checkbox" checked={draft.par_defaut} onChange={(e) => setDraft({ ...draft, par_defaut: e.target.checked })} className="size-4 accent-accent" />{t('tpl.isDefault')}</label>
                </div>
              </section>

              <section className="rounded-xl border border-line bg-surface p-5">
                <h2 className="text-lg font-semibold">{t('tpl.look')}</h2>
                <p className="mb-4 text-sm text-muted">{t('tpl.lookHelp')}</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  {COLOR_KEYS.map((k) => (
                    <Field key={k} label={t(`set.f.${k}`)} htmlFor={`tpl-${k}`}>
                      <div className="flex items-center gap-2">
                        <input type="color" aria-label={t(`set.f.${k}`)} value={/^#[0-9a-f]{6}$/i.test(p[k] ?? '') ? p[k] : '#000000'} onChange={(e) => setParam(k, e.target.value.toUpperCase())} className="h-10 w-14 cursor-pointer rounded-md border border-line bg-surface p-1" />
                        <input id={`tpl-${k}`} maxLength={7} placeholder={t('tpl.inherit')} value={p[k] ?? ''} onChange={(e) => setParam(k, e.target.value)} className={`${inputCls} num`} />
                      </div>
                    </Field>
                  ))}
                  {TEXT_KEYS.map((k) => (
                    <Field key={k} label={t(`set.f.${k}`)} htmlFor={`tpl-${k}`}><input id={`tpl-${k}`} placeholder={t('tpl.inherit')} value={p[k] ?? ''} onChange={(e) => setParam(k, e.target.value)} className={inputCls} /></Field>
                  ))}
                  <Field label={t('set.f.facture_langue')} htmlFor="tpl-langue">
                    <select id="tpl-langue" value={p.facture_langue ?? ''} onChange={(e) => setParam('facture_langue', e.target.value)} className={inputCls}>
                      <option value="">{t('tpl.inherit')}</option><option value="FR">{t('set.opt.FR')}</option><option value="FR_AR">{t('set.opt.FR_AR')}</option>
                    </select>
                  </Field>
                  {BOOL_KEYS.map((k) => (
                    <Field key={k} label={t(`set.f.${k}`)} htmlFor={`tpl-${k}`}>
                      <select id={`tpl-${k}`} value={p[k] ?? ''} onChange={(e) => setParam(k, e.target.value)} className={inputCls}>
                        <option value="">{t('tpl.inherit')}</option><option value="true">{t('common.yes')}</option><option value="false">{t('common.no')}</option>
                      </select>
                    </Field>
                  ))}
                  {AREA_KEYS.map((k) => (
                    <Field key={k} label={t(`set.f.${k}`)} htmlFor={`tpl-${k}`} className="sm:col-span-2"><textarea id={`tpl-${k}`} rows={2} placeholder={t('tpl.inherit')} value={p[k] ?? ''} onChange={(e) => setParam(k, e.target.value)} className={inputCls} /></Field>
                  ))}
                  <Field label={t('set.f.facture_colonnes')} htmlFor="tpl-cols" className="sm:col-span-2">
                    <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={p.facture_colonnes !== undefined} onChange={(e) => setParam('facture_colonnes', e.target.checked ? 'qte,unite,pu,remise,tva,total_ht' : '')} className="accent-accent" />{t('tpl.ownColumns')}</label>
                    {p.facture_colonnes !== undefined && <ColumnsPicker id="tpl-cols" value={p.facture_colonnes} onChange={(v) => setParam('facture_colonnes', v)} />}
                  </Field>
                </div>
              </section>

              <section className="rounded-xl border border-line bg-surface p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-semibold">{t('tpl.layout')}</h2>
                    <p className="text-sm text-muted">{draft.mise_en_page ? t('tpl.layoutCustom') : t('tpl.layoutStandard')}</p>
                  </div>
                  {draft.mise_en_page
                    ? <button type="button" className={btn} onClick={() => setDraft({ ...draft, mise_en_page: null })}>{t('tpl.useStandard')}</button>
                    : <button type="button" className={btn} disabled={!standard.data} onClick={() => standard.data && setDraft({ ...draft, mise_en_page: structuredClone(standard.data) })}><LayoutTemplate size={16} aria-hidden />{t('tpl.design')}</button>}
                </div>
                {draft.mise_en_page && <LayoutDesigner value={draft.mise_en_page} onChange={(l) => setDraft({ ...draft, mise_en_page: l })} standard={standard.data ?? null} />}
              </section>

              <div className="sticky bottom-0 z-30 -mx-6 -mb-6 flex flex-wrap justify-end gap-3 border-t border-line bg-surface px-6 py-3">
                {draft.id && (
                  <button type="button" className={`${btn} me-auto text-danger`} disabled={del.isPending}
                    onClick={async () => { if (await ask({ message: t('tpl.deleteAsk', { nom: draft.nom }), confirmLabel: t('tpl.delete') })) del.mutate(draft.id!) }}><Trash2 size={16} aria-hidden />{t('tpl.delete')}</button>
                )}
                <button type="button" className={btn} disabled={busy} onClick={() => preview(3)}><Eye size={16} aria-hidden />{t('tpl.preview')}</button>
                <button type="button" className={btn} disabled={busy} onClick={() => preview(40)}>{t('tpl.previewLong')}</button>
                <button type="submit" className={primary} disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  )
}
