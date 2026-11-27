import '@testing-library/jest-dom/vitest'
import './i18n'

class RO { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).ResizeObserver ??= RO
Element.prototype.scrollIntoView ??= function () {}
