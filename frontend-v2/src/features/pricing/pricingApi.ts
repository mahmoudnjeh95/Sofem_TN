import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'

export type ConditionType = 'BASE' | 'REMISE_VOLUME' | 'REMISE_CLIENT' | 'MAJORATION'
export const CONDITION_TYPES: ConditionType[] = ['BASE', 'REMISE_VOLUME', 'REMISE_CLIENT', 'MAJORATION']
export type Condition = {
  id: number; condition_type: ConditionType | string; client_id?: number | null; client_nom?: string | null; produit_id?: number | null
  materiau_id?: number | null; variant_key?: string | null; min_qty?: number | null; value_type: 'PERCENT' | 'AMOUNT' | string; value: number
  valid_from?: string | null; valid_to?: string | null; notes?: string | null; actif?: boolean
}
export type ConditionPayload = {
  condition_type: string; client_id: number | null; produit_id: number | null; min_qty: number; value_type: string; value: number
  valid_from: string | null; valid_to: string | null; notes: string | null
}
export type QuoteResult = { unit_price: number; total: number; quantity: number; warning?: string; steps: { type: string; unit: number; delta?: number; value?: number; value_type?: string }[] }

export const useConditions = () => useQuery({ queryKey: ['pricing-conditions'], queryFn: () => api<Condition[]>('/api/pricing/conditions') })
export function useCreateCondition() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: ConditionPayload) => api('/api/pricing/conditions', { method: 'POST', body: b }), onSuccess: () => qc.invalidateQueries({ queryKey: ['pricing-conditions'] }) })
}
export function useDeleteCondition() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (id: number) => api(`/api/pricing/conditions/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['pricing-conditions'] }) })
}
export const useQuote = () =>
  useMutation({ mutationFn: (b: { produit_id: number | null; client_id: number | null; quantity: number; base_price: number | null }) => api<QuoteResult>('/api/pricing/quote', { method: 'POST', body: b }) })
