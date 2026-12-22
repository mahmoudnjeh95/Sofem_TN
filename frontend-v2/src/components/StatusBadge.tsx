import { useT } from '../i18n'

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral'
const TONES: Record<Tone, string> = {
  success: 'bg-success-bg text-success',
  warning: 'bg-warning-bg text-warning',
  danger: 'bg-danger-bg text-danger',
  info: 'bg-info-bg text-info',
  neutral: 'bg-surface-3 text-muted',
}

const MAP: Record<string, Record<string, Tone>> = {
  devis: { BROUILLON: 'neutral', ENVOYE: 'info', ACCEPTE: 'success', REFUSE: 'danger', EXPIRE: 'warning', CONVERTI: 'success' },
  commande: { CONFIRMEE: 'info', EN_PRODUCTION: 'warning', PARTIELLEMENT_LIVREE: 'info', LIVREE: 'success', FACTUREE: 'success', PAYEE: 'success', ANNULEE: 'danger' },
  production: { NON_PRODUIT: 'neutral', EN_PRODUCTION: 'warning', PARTIELLEMENT_LIVRE: 'info', LIVRE: 'success', ANNULEE: 'danger' },
  facturation: { NON_FACTURE: 'neutral', PARTIELLEMENT_FACTURE: 'info', FACTURE: 'success' },
  paiement: { NON_PAYE: 'neutral', PARTIELLEMENT_PAYE: 'warning', PAYE: 'success', ANNULEE: 'danger' },
  facture: { BROUILLON: 'neutral', ENVOYEE: 'info', EN_REGLEMENT: 'warning', PARTIELLE: 'warning', PAYEE: 'success', ANNULEE: 'danger' },
  client: { ACTIF: 'success', INACTIF: 'neutral' },
  machine: { OPERATIONNELLE: 'success', EN_MAINTENANCE: 'warning', EN_PANNE: 'danger', ARRETEE: 'neutral' },
  operateur: { ACTIF: 'success', CONGE: 'warning', INACTIF: 'neutral', RETRAITE: 'neutral', SUSPENDU: 'danger' },
  maintenance: { PLANIFIE: 'info', EN_COURS: 'warning', TERMINE: 'success', ANNULE: 'danger' },
  priorite: { BASSE: 'neutral', NORMAL: 'info', NORMALE: 'info', HAUTE: 'warning', URGENT: 'danger', URGENTE: 'danger' },
  plan: { PLANIFIE: 'info', EN_COURS: 'warning', TERMINE: 'success', ANNULE: 'danger' },
  cq: { CONFORME: 'success', NON_CONFORME: 'danger', EN_ATTENTE: 'neutral', EN_COURS: 'warning' },
  nc: { OUVERTE: 'danger', EN_COURS: 'warning', CLOTUREE: 'success' },
  gravite: { MINEURE: 'info', MAJEURE: 'warning', CRITIQUE: 'danger' },
  of: { DRAFT: 'neutral', APPROVED: 'info', IN_PROGRESS: 'warning', COMPLETED: 'success', CANCELLED: 'danger' },
  ofop: { PENDING: 'neutral', IN_PROGRESS: 'warning', COMPLETED: 'success', CANCELLED: 'danger' },
  rfq: { OUVERTE: 'info', COMMANDEE: 'success', ANNULEE: 'danger' },
  da: { DRAFT: 'neutral', REJECTED: 'danger', PENDING: 'warning', APPROVED: 'info', ORDERED: 'info', RECEIVED: 'success', ANNULE: 'danger', CANCELLED: 'danger' },
  fa: { NEW: 'info', PARTIELLE: 'warning', PAYEE: 'success', ANNULEE: 'danger' },
  bc: { DRAFT: 'neutral', ENVOYE: 'info', RECU: 'success', RECU_PARTIEL: 'warning', ANNULE: 'danger', CANCELLED: 'danger' },
  br: { EN_ATTENTE: 'warning', PARTIEL: 'info', COMPLET: 'success', ANNULE: 'danger' },
  bl: { DRAFT: 'neutral', LIVRE: 'success', LIVRE_PARTIEL: 'warning', ANNULE: 'danger', CANCELLED: 'danger' },
  apv: { PENDING: 'warning', APPROVED: 'success', REJECTED: 'danger', CONSUMED: 'neutral' },
  mon: { RUNNING: 'warning', LATE: 'danger' },
  vat: { FACTURE: 'neutral', AVOIR: 'warning', CHARGE: 'info', RECEPTION: 'info' },
  clo: { OUVERTE: 'neutral', CLOTUREE: 'success', ROUVERTE: 'warning' },
  me: { DANGER: 'danger', CRITICAL: 'danger', WARNING: 'warning', INFO: 'info', PENDING: 'neutral', IN_PROGRESS: 'info', URGENT: 'danger', HAUTE: 'warning', NORMAL: 'neutral' },
  opd: { PENDING: 'neutral', IN_PROGRESS: 'warning', COMPLETED: 'success', PAUSED: 'info', URGENTE: 'danger', URGENT: 'danger', HAUTE: 'warning', NORMALE: 'neutral', NORMAL: 'neutral', BASSE: 'neutral', CRITICAL: 'danger', WARNING: 'warning', INFO: 'info', OK: 'success', LOW: 'warning', MISSING: 'danger' },
  opt: { ACTIF: 'success', INACTIF: 'neutral' },
  usr: { ACTIF: 'success', INACTIF: 'neutral' },
  usrpw: { set: 'success', temp: 'warning', none: 'danger' },
  trs: { ENTREE: 'success', SORTIE: 'danger', RECU: 'info', A_SOUMETTRE: 'warning', SOUMIS: 'info', ENCAISSE: 'success', REFUSE: 'danger', ANNULE: 'danger', PLANIFIE: 'info', PAYEE: 'success' },
  pay: { BROUILLON: 'neutral', VALIDE: 'info', PAYE: 'success', ANNULE: 'danger' },
  venc: { VALIDE: 'success', ANNULE: 'danger', EN_ATTENTE: 'warning', RECU: 'info', ENCAISSE: 'success', REFUSE: 'danger', EN_COURS: 'warning', SOLDE: 'success', PLANIFIE: 'info', PLACE: 'warning' },
  vadj: { ATTENDU: 'warning', RECU: 'success', VALIDE: 'success', ANNULE: 'danger' },
  act: { CREATE: 'success', UPDATE: 'info', DELETE: 'danger', CANCEL: 'warning', LOGIN: 'neutral', STATUS_CHANGED: 'info', APPROVED: 'success', REJECTED: 'danger', STOCK_MOVEMENT: 'info', EXPORTED: 'neutral' },
  ana: { CRITIQUE: 'danger', ATTENTION: 'warning', INFO: 'info', ENTREE: 'success', SORTIE: 'warning' },
  exp: { BROUILLON: 'neutral', A_APPROUVER: 'warning', APPROUVEE: 'info', PAYEE: 'success', REJETEE: 'danger', ANNULEE: 'neutral' },
  cal: { DRAFT: 'neutral', PENDING: 'warning', APPROVED: 'info', REJECTED: 'danger', ORDERED: 'info', RECEIVED: 'success', CANCELLED: 'danger', IN_PROGRESS: 'warning', COMPLETED: 'success', ENVOYE: 'info', RECU: 'success', RECU_PARTIEL: 'warning', ANNULE: 'danger', EN_ATTENTE: 'warning', PARTIEL: 'info', COMPLET: 'success', CONFORME: 'success', NON_CONFORME: 'danger', EN_COURS: 'warning', PLANIFIE: 'info', TERMINE: 'success' },
  job: { queued: 'info', running: 'warning', done: 'success', failed: 'danger', cancelled: 'neutral' },
  svc: { closed: 'success', half_open: 'warning', open: 'danger' },
  acct: { ACTIF: 'success', INACTIF: 'neutral', VALIDE: 'success', ANNULE: 'danger', RAPPROCHE: 'success', NON_RAPPROCHE: 'neutral' },
}

/** Status pill. Always text + colour, never colour alone. Unknown values render raw and neutral. */
export function StatusBadge({ kind, value }: { kind: keyof typeof MAP; value?: string | null }) {
  const { t, i18n } = useT()
  if (!value) return null
  const tone = MAP[kind]?.[value] ?? 'neutral'
  const key = `status.${kind}.${value}`
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{i18n.exists(key) ? t(key) : value}</span>
}
