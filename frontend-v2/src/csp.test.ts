// The page is served with a strict Content-Security-Policy (backend/main.py: no third-party host, no inline script or
// style). These tests keep the front end inside it. The real proof is scripts/csp-probe.mjs, run in a browser.
import indexHtml from '../index.html?raw'
import mainSrc from './main.tsx?raw'
import fontsSrc from './fonts.ts?raw'
import indexCss from './index.css?raw'
import themeSrc from './lib/theme.tsx?raw'
import nonceSrc from './nonce.ts?raw'

test('index.html loads nothing from another origin and has no inline script or style', () => {
  expect(indexHtml.match(/https?:\/\/[^\s"'<>)]+/g) ?? []).toEqual([])
  expect(indexHtml).not.toMatch(/<style\b/i)
  expect(indexHtml).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i)           // every <script> has a src
  expect(indexHtml).not.toMatch(/\son[a-z]+\s*=/i)                          // no inline event handler
})

test('the page carries the nonce placeholder the server fills, and nonce.ts runs before everything else', () => {
  expect(indexHtml).toContain('<meta name="csp-nonce" content="__CSP_NONCE__" />')
  expect(mainSrc.trimStart().startsWith("import './nonce'")).toBe(true)
  expect(nonceSrc).toContain('__webpack_nonce__')
})

test('the fonts and the colour tokens are bundled, not injected or fetched from a CDN', () => {
  expect(mainSrc).toContain("import './fonts'")
  expect(mainSrc).toContain("import 'virtual:sofem-tokens.css'")
  expect(fontsSrc).not.toMatch(/https?:\/\//)
  expect(indexCss).not.toMatch(/@import\s+url\(\s*['"]?https?:/i)
  expect(themeSrc).not.toMatch(/createElement\(['"]style['"]\)/)
})

test('no source file creates a <style> element at run time', () => {
  const files = import.meta.glob(['./**/*.ts', './**/*.tsx', '!./**/*.test.ts', '!./**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const hits = Object.entries(files).filter(([, src]) => /createElement\(\s*['"]style['"]\s*\)|insertAdjacentHTML\([^)]*<style/.test(src)).map(([f]) => f)
  expect(Object.keys(files).length).toBeGreaterThan(100)                      // the glob really saw the sources
  expect(hits).toEqual([])
})
