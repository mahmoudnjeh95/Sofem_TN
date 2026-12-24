import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'

export type MaterialState = { of_id: number; etat: 'PRET' | 'ATTENDU' | 'MANQUE'; manques: { materiau_nom: string; manque: number; unite?: string | null; attendu: boolean }[] }

/** Materials of the work orders not started, by order. The server shares the stock between them. */
export function useMaterials(enabled = true) {
  const { data } = useQuery({ queryKey: ['of', 'materials'], queryFn: () => api<MaterialState[]>('/api/of/matieres-pretes'), retry: false, enabled })
  return new Map((data ?? []).map((m) => [m.of_id, m]))
}
