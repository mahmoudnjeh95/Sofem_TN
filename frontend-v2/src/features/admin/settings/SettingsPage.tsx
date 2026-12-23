import { Flash } from '../../../components/Flash'
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useT } from '../../../i18n'
import { useAuth } from '../../../auth/authContext'
import { Field, inputCls } from '../../../components/Field'
import { PageHeader } from '../../../components/PageHeader'
import { QueryError } from '../../../components/QueryState'
import { SmartSelect } from '../../../components/smart-select'
import { api } from '../../../lib/api'
import { FIELD_BY_KEY, HIDDEN_KEYS, SECTIONS, type Kind } from './settingsSchema'
import { SigningCertificateCard } from './SigningCertificateCard'
import { TtnConnectionCard } from './TtnConnectionCard'
import { ApprovalLimitsCard } from './ApprovalLimitsCard'
import { DocumentLookCard } from './DocumentLookCard'
import { ColumnsPicker } from './ColumnsPicker'
import { useUnsavedGuard } from '../../../lib/useDraft'

// Row of GET /api/settings: rows grouped by `groupe`; `valeur_parsed` is the typed value.
type Raw = { cle: string; valeur?: string | null; valeur_parsed?: unknown; type?: string; label?: string | null; description?: string | null; deplace?: string | null }
type Grouped = Record<string, Raw[]>
type Value = string | number | boolean
/** moved: the value now lives in Finance › Paramètres financiers (dated, with history): shown read-only here. */
type Item = { cle: string; kind: Kind; label: string; description?: string; options?: string[]; step?: string; base: Value; moved?: boolean }
type Section = { id: string; title: string; desc?: string; items: Item[] }

const FORM = 'set-form'
const TRUE_WORDS = ['true', '1', 'yes']

/** Stored value as the form shows it: booleans as booleans, numbers and text as strings. */
function baseValue(kind: Kind, row?: Raw, def?: Value): Value {
  if (!row) return kind === 'boolean' ? Boolean(def) : def === undefined ? '' : String(def)
  if (kind === 'boolean') return typeof row.valeur_parsed === 'boolean' ? row.valeur_parsed : TRUE_WORDS.includes(String(row.valeur))
  if (kind === 'number' && typeof row.valeur_parsed === 'number') return String(row.valeur_parsed)
  return String(row.valeur ?? '')
}

/** Equal as the user sees it: '9.10' and '9.1' are the same number. */
const sameValue = (kind: Kind, a: Value, b: Value) =>
  kind === 'number' && a !== '' && b !== '' ? Number(a) === Number(b) : String(a) === String(b)

const serverKind = (type?: string): Kind => (type === 'boolean' ? 'boolean' : type === 'number' ? 'number' : 'text')

export function SettingsPage() {
  const { t } = useT()
  const qc = useQueryClient()
  const { session } = useAuth()
  const admin = session?.role === 'ADMIN'
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['settings'], queryFn: () => api<Grouped>('/api/settings') })
  const [edits, setEdits] = useState<Record<string, Value>>({})
  const [saved, setSaved] = useState(false)
  const [find, setFind] = useState('')
  const [err, setErr] = useState('')

  const sections = useMemo<Section[]>(() => {
    const rows = new Map<string, Raw>()
    for (const list of Object.values(data ?? {})) for (const r of list ?? []) if (r && typeof r.cle === 'string') rows.set(r.cle, r)
    const known: Section[] = SECTIONS.map((s) => ({
      id: s.id,
      title: t(`set.s.${s.id}`),
      desc: t(`set.sd.${s.id}`),
      items: s.fields.map((f) => ({
        cle: f.cle, kind: f.kind, label: t(`set.f.${f.cle}`), options: f.options, step: f.step,
        description: f.description ? t(`set.d.${f.cle}`) : undefined,
        base: baseValue(f.kind, rows.get(f.cle), f.def), moved: !!rows.get(f.cle)?.deplace,
      })),
    }))
    // Keys the server has but this page does not know: shown by their own group, typed from the server.
    const extra = new Map<string, Section>()
    for (const [group, list] of Object.entries(data ?? {})) {
      for (const r of list ?? []) {
        if (!r || FIELD_BY_KEY.has(r.cle) || HIDDEN_KEYS.includes(r.cle)) continue
        const kind = serverKind(r.type)
        const sec = extra.get(group) ?? { id: `x:${group}`, title: t(`set.group.${group}`, { defaultValue: group.charAt(0).toUpperCase() + group.slice(1) }), items: [] }
        sec.items.push({ cle: r.cle, kind, label: r.label || r.description || r.cle.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), description: (r.label && r.description) || undefined, step: 'any', base: baseValue(kind, r), moved: !!r.deplace })
        extra.set(group, sec)
      }
    }
    return [...known, ...extra.values()]
  }, [data, t])

  const items = useMemo(() => sections.flatMap((s) => s.items), [sections])
  const dirty = items.filter((i) => i.cle in edits && !sameValue(i.kind, edits[i.cle], i.base))
  useUnsavedGuard(dirty.length > 0, t('unsaved.text'))
  const current = (i: Item): Value => (i.cle in edits ? edits[i.cle] : i.base)

  const mut = useMutation({
    mutationFn: (settings: Record<string, Value>) => api('/api/settings/bulk', { method: 'PUT', body: { settings } }),
    onSuccess: async () => {
      // Other pages read the flat settings: refresh them too, before the form takes the stored values back.
      await Promise.all([qc.invalidateQueries({ queryKey: ['settings'] }), qc.invalidateQueries({ queryKey: ['settings-flat'] })])
    },
  })

  function change(cle: string, v: Value) {
    setEdits((e) => ({ ...e, [cle]: v }))
    setSaved(false)
    setErr('')
  }
  function cancel() {
    setEdits({})
    setSaved(false)
    setErr('')
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    setSaved(false)
    const settings: Record<string, Value> = {}
    for (const i of dirty) {
      const v = current(i)
      if (i.kind === 'boolean') settings[i.cle] = Boolean(v)
      else if (i.kind === 'number') {
        if (v === '' || !Number.isFinite(Number(v))) return setErr(t('set.numberRequired', { label: i.label }))
        settings[i.cle] = Number(v)
      } else if (i.kind === 'color') {
        if (!/^#[0-9a-f]{6}$/i.test(String(v).trim())) return setErr(t('set.colorInvalid', { label: i.label }))
        settings[i.cle] = String(v).trim().toUpperCase()
      } else settings[i.cle] = String(v)
    }
    if (Object.keys(settings).length === 0) return
    try {
      await mut.mutateAsync(settings)
      setEdits({})
      setSaved(true)
    } catch (x) {
      setErr((x as Error).message)
    }
  }

  // Search ignores case and accents; a section title match shows the whole section.
  const plain = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const needle = plain(find.trim())
  const matches = (s: Section) => !needle || plain(s.title).includes(needle) || s.items.some((i) => plain(`${i.label} ${i.description ?? ''} ${i.cle}`).includes(needle))
  const readOnly = !admin
  const canSave = admin && dirty.length > 0 && !mut.isPending

  function renderField(i: Item) {
    const id = `set-${i.cle}`
    const v = current(i)
    const disabled = readOnly || mut.isPending || !!i.moved
    if (i.moved) {
      return (
        <Field key={i.cle} label={i.label} htmlFor={id}>
          <input id={id} value={i.kind === 'boolean' ? (v === true ? t('fp.yes') : t('fp.no')) : String(v)} disabled readOnly className={inputCls} />
          <p className="mt-1 text-xs text-muted">{t('set.movedToParams')} <Link to="/finance/parameters" className="text-accent underline">{t('nav.i.financialParams')}</Link></p>
        </Field>
      )
    }
    if (i.kind === 'boolean') {
      return (
        <label key={i.cle} htmlFor={id} className="flex items-center justify-between gap-4 rounded-md border border-line bg-surface-2 px-3 py-2 sm:col-span-2">
          <span className="text-sm font-medium">{i.label}</span>
          <input id={id} type="checkbox" role="switch" checked={v === true} disabled={disabled} onChange={(e) => change(i.cle, e.target.checked)} className="size-4 accent-accent" />
        </label>
      )
    }
    if (i.kind === 'select') {
      const opts = (i.options ?? []).map((o) => ({ value: o, label: t(`set.opt.${o}`) }))
      return (
        <Field key={i.cle} label={i.label} htmlFor={id}>
          <SmartSelect id={id} options={opts} value={String(v) || null} clearable={false} disabled={disabled} placeholder={t('set.choose')} onChange={(nv) => change(i.cle, nv === null ? '' : String(nv))} />
          {i.description && <p className="mt-1 text-xs text-muted">{i.description}</p>}
        </Field>
      )
    }
    if (i.kind === 'columns') {
      return (
        <Field key={i.cle} label={i.label} htmlFor={id} className="sm:col-span-2">
          <ColumnsPicker id={id} value={String(v)} disabled={disabled} onChange={(nv) => change(i.cle, nv)} />
          {i.description && <p className="mt-1 text-xs text-muted">{i.description}</p>}
        </Field>
      )
    }
    if (i.kind === 'textarea') {
      return (
        <Field key={i.cle} label={i.label} htmlFor={id} className="sm:col-span-2">
          <textarea id={id} rows={3} value={String(v)} disabled={disabled} onChange={(e) => change(i.cle, e.target.value)} className={inputCls} />
        </Field>
      )
    }
    if (i.kind === 'color') {
      const hex = /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : '#000000'
      return (
        <Field key={i.cle} label={i.label} htmlFor={id}>
          <div className="flex items-center gap-2">
            <input type="color" aria-label={i.label} value={hex} disabled={disabled} onChange={(e) => change(i.cle, e.target.value.toUpperCase())} className="h-10 w-14 cursor-pointer rounded-md border border-line bg-surface p-1" />
            <input id={id} value={String(v)} disabled={disabled} maxLength={7} placeholder="#RRGGBB" onChange={(e) => change(i.cle, e.target.value)} className={`${inputCls} num`} />
          </div>
        </Field>
      )
    }
    const type = i.kind === 'number' ? 'number' : i.kind === 'email' ? 'email' : i.kind === 'time' ? 'time' : 'text'
    return (
      <Field key={i.cle} label={i.label} htmlFor={id}>
        <input id={id} type={type} inputMode={i.kind === 'number' ? 'decimal' : undefined} step={i.kind === 'number' ? i.step ?? 'any' : undefined} value={String(v)} disabled={disabled} onChange={(e) => change(i.cle, e.target.value)} className={inputCls} />
        {i.description && <p className="mt-1 text-xs text-muted">{i.description}</p>}
      </Field>
    )
  }

  return (
    <div>
      <PageHeader
        title={t('set.title')}
        subtitle={t('set.subtitle')}
      />
      {readOnly && <p className="mb-4 rounded-md bg-info-bg px-4 py-3 text-info">{t('set.readOnly')}</p>}
      {error ? <QueryError error={error} onRetry={() => refetch()} /> : isLoading ? <p className="text-muted">{t('common.loading')}</p> : (
        <form id={FORM} onSubmit={submit} noValidate className="space-y-6">
          <Flash text={saved ? t('set.saved') : ''} className="" />
          {err && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{err}</p>}
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('set.search')} aria-label={t('set.search')} className={`${inputCls} max-w-md`} />
          {needle && !sections.some(matches) && <p className="text-muted">{t('set.searchNone')}</p>}
          {sections.map((s) => (
            // Hidden, not removed: what was typed stays in the form.
            <section key={s.id} hidden={!matches(s)} className="rounded-xl border border-line bg-surface p-5">
              <h2 className="text-lg font-semibold">{s.title}</h2>
              {s.desc && <p className="mb-4 text-sm text-muted">{s.desc}</p>}
              <div className="grid gap-4 sm:grid-cols-2">{(needle && !plain(s.title).includes(needle) ? s.items.filter((i) => plain(`${i.label} ${i.description ?? ''} ${i.cle}`).includes(needle)) : s.items).map(renderField)}</div>
              {s.id === 'pdf' && <DocumentLookCard admin={admin} pending={Object.fromEntries(s.items.map((i) => [i.cle, current(i)]))} />}
            </section>
          ))}
        </form>
      )}
      <div className="mt-6 space-y-6"><ApprovalLimitsCard admin={admin} /><SigningCertificateCard admin={admin} /><TtnConnectionCard admin={admin} /></div>
      {/* At the bottom and always in reach: the page is long. */}
      {admin && (
        <div className="sticky bottom-0 z-30 mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-surface py-3">
          {dirty.length > 0 && <span className="me-auto text-sm text-muted">{t('set.dirty')}</span>}
          <button type="button" onClick={cancel} disabled={dirty.length === 0 || mut.isPending} className="rounded-md border border-line px-4 py-2 hover:bg-surface-3 disabled:opacity-60">{t('common.cancel')}</button>
          <button type="submit" form={FORM} disabled={!canSave} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{mut.isPending ? t('common.saving') : t('common.save')}</button>
        </div>
      )}
    </div>
  )
}
