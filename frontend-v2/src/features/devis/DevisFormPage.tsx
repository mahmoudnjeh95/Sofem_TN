import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import { useT } from '../../i18n'
import { AutoInput, Field, inputCls } from '../../components/Field'
import { PageHeader } from '../../components/PageHeader'
import { SmartSelect, type Option } from '../../components/smart-select'
import { reduceAuto, type AutoState } from '../../lib/autofill'
import { addDays, isoToday } from '../../lib/dates'
import { money } from '../../lib/format'
import { useClients, useProduits, useRates } from '../../lib/queries'
import { computeTotals } from '../../lib/totals'
import { useCreateDevis, type DevisPayload } from './devisApi'
import { headRules, lineRules, type Head, type Line } from './devisRules'

const PROSPECT = 'prospect'
const num = (v: string) => (v === '' ? undefined : Number(v))
const newLine = (): AutoState<Line> => ({ values: { produit_id: null, designation: '', quantite: 1 }, touched: new Set(), auto: new Set() })

function initialHead(): AutoState<Head> {
  const today = isoToday()
  return reduceAuto<Head>(
    { values: { client_id: null, client_nom: '', date_devis: '', date_validite: '', notes: '' }, touched: new Set(), auto: new Set() },
    'date_devis', today, false, headRules, null,
  )
}

export function DevisFormPage() {
  const { t, i18n } = useT()
  const navigate = useNavigate()
  const { data: clients = [] } = useClients()
  const { data: produits = [] } = useProduits()
  const rates = useRates()
  const create = useCreateDevis()
  const [head, setHead] = useState(initialHead)
  const [lines, setLines] = useState<AutoState<Line>[]>(() => [newLine()])
  const [error, setError] = useState('')
  const h = head.values

  const setH = <K extends keyof Head>(k: K, v: Head[K]) => setHead((s) => reduceAuto(s, k, v, true, headRules, null))
  const setL = <K extends keyof Line>(i: number, k: K, v: Line[K]) =>
    setLines((ls) => ls.map((s, j) => (j === i ? reduceAuto(s, k, v, true, lineRules, { produits }) : s)))

  const clientOptions = useMemo<Option[]>(() => {
    const o: Option[] = clients.map((c) => ({ value: c.id, label: c.nom, hint: c.ville ?? c.code ?? undefined, keywords: [c.code ?? ''] }))
    if (h.client_nom) o.unshift({ value: PROSPECT, label: h.client_nom, hint: t('quotes.prospect') })
    return o
  }, [clients, h.client_nom, t])
  const produitOptions = useMemo<Option[]>(
    () => produits.map((p) => ({ value: p.id, label: p.nom, hint: p.code ?? undefined, group: p.famille ?? undefined, keywords: [p.code ?? ''] })),
    [produits],
  )
  const client = clients.find((c) => c.id === h.client_id)

  const validLines = lines.map((l) => l.values).filter((l) => l.designation.trim() !== '')
  const totals = computeTotals(validLines.reduce((s, l) => s + (l.quantite ?? 0) * (l.prix_unitaire_ht ?? 0), 0), rates)
  const fmt = (n: number) => money(n, 'TND', i18n.language)

  async function save() {
    setError('')
    if (validLines.length === 0) return setError(t('quotes.needLine'))
    const body: DevisPayload = {
      client_id: h.client_id, client_nom: h.client_id ? null : h.client_nom.trim() || null,
      date_devis: h.date_devis || isoToday(), date_validite: h.date_validite || addDays(h.date_devis || isoToday(), 30), notes: h.notes,
      lignes: validLines.map((l) => ({ produit_id: l.produit_id, designation: l.designation.trim(), quantite: l.quantite ?? 0, prix_unitaire_ht: l.prix_unitaire_ht ?? 0 })),
    }
    try {
      const res = await create.mutateAsync(body)
      navigate(`/sales/quotes/${res.id}`)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const none = t('quotes.customerCard.none')
  return (
    <div>
      <PageHeader title={t('quotes.new')} />
      <div className="mx-auto max-w-5xl space-y-6">
        <section className="rounded-xl border border-line bg-surface p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('quotes.customer')} htmlFor="q-client" className="sm:col-span-2">
              <SmartSelect
                id="q-client" options={clientOptions} placeholder={t('quotes.customerPlaceholder')} clearable
                value={h.client_id ?? (h.client_nom ? PROSPECT : null)}
                onChange={(v) => { setH('client_id', typeof v === 'number' ? v : null); if (v !== PROSPECT) setH('client_nom', '') }}
                onCreate={(qy) => { setH('client_id', null); setH('client_nom', qy) }}
              />
            </Field>
            {client && (
              <section role="region" aria-label={t('quotes.customerInfo')} className="rounded-md bg-surface-2 px-4 py-3 text-sm sm:col-span-2">
                <p className="mb-1">{[client.adresse, client.ville].filter(Boolean).join(', ') || none}</p>
                <p className="text-muted">
                  {t('quotes.customerCard.payMode')} : <span className="text-fg">{client.mode_reglement || none}</span>
                  {' · '}{t('quotes.customerCard.delay')} : <span className="text-fg">{client.delai_paiement_jours == null ? none : client.delai_paiement_jours === 0 ? t('common.cash') : t('common.days', { n: client.delai_paiement_jours })}</span>
                  {client.plafond_credit != null && <>{' · '}{t('quotes.customerCard.limit')} : <span className="num text-fg">{money(client.plafond_credit, 'TND', i18n.language, 0)}</span></>}
                </p>
              </section>
            )}
            <Field label={t('quotes.date')} htmlFor="q-date"><input id="q-date" type="date" value={h.date_devis} onChange={(e) => setH('date_devis', e.target.value)} className={inputCls} /></Field>
            <Field label={t('quotes.validUntil')} htmlFor="q-valid">
              <AutoInput id="q-valid" type="date" value={h.date_validite} auto={head.auto.has('date_validite')} onChange={(e) => setH('date_validite', e.target.value)} />
            </Field>
          </div>
        </section>

        <section className="rounded-xl border border-line bg-surface p-5">
          <h2 className="mb-3 text-base font-semibold">{t('quotes.lines')}</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] table-fixed border-separate border-spacing-y-2 text-left">
              <colgroup><col className="w-64" /><col /><col className="w-28" /><col className="w-44" /><col className="w-36" /><col className="w-10" /></colgroup>
              <thead>
                <tr className="text-sm text-muted">
                  <th className="pr-2 font-medium">{t('quotes.item')}</th><th className="pr-2 font-medium">{t('quotes.designation')}</th>
                  <th className="pr-2 font-medium">{t('quotes.qty')}</th><th className="pr-2 font-medium">{t('quotes.unitPrice')}</th>
                  <th className="text-right font-medium">{t('quotes.lineTotal')}</th><th />
                </tr>
              </thead>
              <tbody>
                {lines.map(({ values: l, auto }, i) => (
                  <tr key={i} className="align-top">
                    <td className="pr-2"><SmartSelect ariaLabel={t('quotes.item')} storageKey="devis-item" options={produitOptions} value={l.produit_id} onChange={(v) => setL(i, 'produit_id', v === null ? null : Number(v))} placeholder={t('quotes.itemPlaceholder')} clearable /></td>
                    <td className="pr-2"><AutoInput aria-label={t('quotes.designation')} value={l.designation} auto={auto.has('designation')} onChange={(e) => setL(i, 'designation', e.target.value)} /></td>
                    <td className="pr-2">
                      <input aria-label={t('quotes.qty')} type="number" min={0} step="any" value={l.quantite ?? ''} onChange={(e) => setL(i, 'quantite', num(e.target.value))} className={`${inputCls} num`} />
                      {l.unite && <span className="mt-1 block text-xs text-muted">{l.unite}</span>}
                    </td>
                    <td className="pr-2"><AutoInput aria-label={t('quotes.unitPrice')} type="number" min={0} step="any" value={l.prix_unitaire_ht ?? ''} auto={auto.has('prix_unitaire_ht')} onChange={(e) => setL(i, 'prix_unitaire_ht', num(e.target.value))} className="num" /></td>
                    <td className="num whitespace-nowrap pt-2 text-right font-medium">{fmt((l.quantite ?? 0) * (l.prix_unitaire_ht ?? 0))}</td>
                    <td className="pt-1 pl-2"><button type="button" aria-label={t('quotes.removeLine')} onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls))} className="rounded p-2 text-muted hover:bg-danger-bg hover:text-danger"><Trash2 size={16} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" onClick={() => setLines((ls) => [...ls, newLine()])} className="mt-2 inline-flex items-center gap-2 rounded-md border border-dashed border-line px-3 py-2 text-accent hover:border-accent"><Plus size={16} aria-hidden />{t('quotes.addLine')}</button>
          <p className="mt-3 text-sm text-muted">{t('quotes.autoHint')}</p>
        </section>

        <section className="rounded-xl border border-line bg-surface p-5">
          <Field label={t('quotes.notes')} htmlFor="q-notes"><textarea id="q-notes" rows={3} value={h.notes} onChange={(e) => setH('notes', e.target.value)} className={inputCls} /></Field>
        </section>

        {error && <p role="alert" className="rounded-md bg-danger-bg px-4 py-3 text-danger">{error}</p>}
      </div>

      <div className="sticky bottom-0 z-30 -mx-6 -mb-6 mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-line bg-surface px-6 py-3">
        <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <div className="flex gap-2"><dt className="text-muted">{t('quotes.subtotal')}</dt><dd data-testid="total-ht" className="num">{fmt(totals.ht)}</dd></div>
          <div className="flex gap-2"><dt className="text-muted">{t('quotes.fodec')}</dt><dd data-testid="total-fodec" className="num">{fmt(totals.fodec)}</dd></div>
          <div className="flex gap-2"><dt className="text-muted">{t('quotes.vat')}</dt><dd data-testid="total-tva" className="num">{fmt(totals.tva)}</dd></div>
          <div className="flex gap-2"><dt className="text-muted">{t('quotes.stamp')}</dt><dd data-testid="total-timbre" className="num">{fmt(totals.timbre)}</dd></div>
          <div className="flex gap-2 text-lg font-semibold"><dt>{t('quotes.total')}</dt><dd data-testid="total-ttc" className="num">{fmt(totals.ttc)}</dd></div>
        </dl>
        <button type="button" onClick={save} disabled={create.isPending} className="rounded-md bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60">{create.isPending ? t('common.saving') : t('quotes.saveDraft')}</button>
      </div>
    </div>
  )
}
