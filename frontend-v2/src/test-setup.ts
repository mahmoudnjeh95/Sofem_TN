import '@testing-library/jest-dom/vitest'
import './i18n'
import { configure } from '@testing-library/react'

// 900+ tests run in parallel and pages load lazily: 1 s is too tight for findBy* on a busy machine.
configure({ asyncUtilTimeout: 3000 })

class RO { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).ResizeObserver ??= RO
Element.prototype.scrollIntoView ??= function () {}
