import { QueryClient } from '@tanstack/react-query'
import { ApiError } from './api'
import { isVersionConflict, reloadOnConflict, shownVersion } from './version'

const conflict = new ApiError('Ce document a été modifié', 409, { error: { code: 'VERSION_CONFLICT' } })
conflict.code = 'VERSION_CONFLICT'

test('only a 409 VERSION_CONFLICT is a version conflict', () => {
  expect(isVersionConflict(conflict)).toBe(true)
  const other409 = new ApiError('Statut impossible', 409, {}); other409.code = 'HTTP_409'
  expect(isVersionConflict(other409)).toBe(false)
  expect(isVersionConflict(new ApiError('x', 500, {}))).toBe(false)
  expect(isVersionConflict(new Error('VERSION_CONFLICT'))).toBe(false)
  expect(isVersionConflict(undefined)).toBe(false)
})

test('shownVersion reads the cached document, and nothing else', () => {
  const qc = new QueryClient()
  qc.setQueryData(['devis', 3], { id: 3, version: 7 })
  qc.setQueryData(['devis', 4], { id: 4 })
  qc.setQueryData(['devis', 5], { id: 5, version: '7' })
  expect(shownVersion(qc, ['devis', 3])).toBe(7)
  expect(shownVersion(qc, ['devis', 4])).toBeUndefined()      // legacy rows without a version: no check
  expect(shownVersion(qc, ['devis', 5])).toBeUndefined()
  expect(shownVersion(qc, ['devis', 99])).toBeUndefined()
})

test('after a refused edit the shown document is reloaded; other errors leave it alone', () => {
  const qc = new QueryClient()
  const spy = vi.spyOn(qc, 'invalidateQueries')
  reloadOnConflict(qc, ['devis', 3])(new Error('boom'))
  expect(spy).not.toHaveBeenCalled()
  reloadOnConflict(qc, ['devis', 3])(conflict)
  expect(spy).toHaveBeenCalledWith({ queryKey: ['devis', 3] })
})
