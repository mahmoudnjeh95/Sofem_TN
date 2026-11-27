import type { Option } from '../../components/smart-select'

export type Client = { id: number; name: string; city: string; terms: string; tva: number; currency: string; address: string }
export type Product = { id: number; name: string; family: string; unit: string; price: number; tva: number; code: string }

export const CLIENTS: Client[] = [
  { id: 1, name: 'Delta Mécanique SARL', city: 'Sfax', terms: '30 jours', tva: 19, currency: 'TND', address: 'Route de Gabès km 4, 3000 Sfax' },
  { id: 2, name: 'Tunisie Câbles', city: 'Tunis', terms: '60 jours', tva: 19, currency: 'TND', address: 'Zone industrielle Ben Arous, 2013 Tunis' },
  { id: 3, name: 'Atelier Ben Salah', city: 'Sousse', terms: 'Comptant', tva: 19, currency: 'TND', address: 'Rue de l’Industrie 12, 4000 Sousse' },
  { id: 4, name: 'Mediterranean Steel GmbH', city: 'Hamburg', terms: '50 % à la commande', tva: 0, currency: 'EUR', address: 'Hafenstraße 18, 20457 Hamburg' },
  { id: 5, name: 'Sotupa Industries', city: 'Bizerte', terms: '30 jours', tva: 19, currency: 'TND', address: 'Zone franche, 7000 Bizerte' },
  { id: 6, name: 'Garage Moderne', city: 'Monastir', terms: 'Comptant', tva: 7, currency: 'TND', address: 'Avenue Habib Bourguiba 88, 5000 Monastir' },
  { id: 7, name: 'Alu Maghreb', city: 'Tunis', terms: '45 jours', tva: 19, currency: 'TND', address: 'Rue des Métiers, 1002 Tunis' },
  { id: 8, name: 'Nord Fixations', city: 'Lille', terms: '30 jours', tva: 0, currency: 'EUR', address: '14 rue du Faubourg, 59000 Lille' },
]

export const PRODUCTS: Product[] = [
  { id: 1, code: 'AX-120', name: 'Axe transmission Ø120', family: 'Arbres', unit: 'pièce', price: 125, tva: 19 },
  { id: 2, code: 'AX-160', name: 'Axe transmission Ø160', family: 'Arbres', unit: 'pièce', price: 188, tva: 19 },
  { id: 3, code: 'BG-45', name: 'Bague bronze Ø45', family: 'Bagues', unit: 'pièce', price: 14.5, tva: 19 },
  { id: 4, code: 'BG-60', name: 'Bague bronze Ø60', family: 'Bagues', unit: 'pièce', price: 19.75, tva: 19 },
  { id: 5, code: 'PL-S355', name: 'Plaque acier S355 10 mm', family: 'Tôlerie', unit: 'm²', price: 96, tva: 19 },
  { id: 6, code: 'PL-INOX', name: 'Plaque inox 304 3 mm', family: 'Tôlerie', unit: 'm²', price: 142, tva: 19 },
  { id: 7, code: 'TB-40', name: 'Tube carré 40×40', family: 'Tôlerie', unit: 'm', price: 11.2, tva: 19 },
  { id: 8, code: 'VS-M12', name: 'Vis HR M12 (boîte de 100)', family: 'Fixations', unit: 'boîte', price: 38, tva: 19 },
  { id: 9, code: 'RD-30', name: 'Roulement 6306', family: 'Fixations', unit: 'pièce', price: 24, tva: 19 },
  { id: 10, code: 'SV-USI', name: 'Usinage sur plan', family: 'Services', unit: 'heure', price: 55, tva: 19 },
  { id: 11, code: 'SV-SOU', name: 'Soudure atelier', family: 'Services', unit: 'heure', price: 48, tva: 19 },
  { id: 12, code: 'SV-LIV', name: 'Livraison Grand Tunis', family: 'Services', unit: 'forfait', price: 60, tva: 7 },
]

export const TERMS = ['Comptant', '30 jours', '45 jours', '60 jours', '50 % à la commande']
export const CURRENCIES = ['TND', 'EUR', 'USD']
export const TVA_RATES = [0, 7, 13, 19]
export const UNITS = ['pièce', 'm', 'm²', 'boîte', 'heure', 'forfait']
export const DEPOSIT_BY_TERMS: Record<string, number> = { Comptant: 100, '50 % à la commande': 50 }

export const clientOptions: Option[] = CLIENTS.map((c) => ({ value: c.id, label: c.name, hint: c.city }))
export const productOptions: Option[] = PRODUCTS.map((p) => ({ value: p.id, label: p.name, hint: p.code, group: p.family, keywords: [p.code] }))
export const termsOptions: Option[] = TERMS.map((x) => ({ value: x, label: x }))
export const currencyOptions: Option[] = CURRENCIES.map((x) => ({ value: x, label: x }))
export const tvaOptions: Option[] = TVA_RATES.map((x) => ({ value: x, label: `${x} %` }))
export const unitOptions: Option[] = UNITS.map((x) => ({ value: x, label: x }))
