/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { tokensCss } from './src/styles/tokens.ts'

/** The colour tokens (src/styles/tokens.ts, also read by the contrast tests) as a real stylesheet: `import 'virtual:sofem-tokens.css'`.
 *  It used to be injected at runtime as an inline <style>, which a strict style-src (no 'unsafe-inline') refuses. */
function tokensStylesheet(): Plugin {
  const id = 'virtual:sofem-tokens.css'
  return {
    name: 'sofem-tokens-css',
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load: (resolved) => (resolved === `\0${id}` ? tokensCss() : undefined),
  }
}

/** Writes the list of built files (and a version derived from them) into sw.js, so the service
 *  worker saves the whole app at install and drops the previous version's cache after a deploy. */
function precacheList(): Plugin {
  return {
    name: 'sofem-precache-list',
    apply: 'build',
    writeBundle(options, bundle) {
      const dir = options.dir!
      const files = Object.keys(bundle).filter((f) => f.startsWith('assets/')).sort()
      const urls = [...files, 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'sofem-logo.png'].map((f) => `/app/${f}`)
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12)
      const sw = join(dir, 'sw.js')
      const src = readFileSync(sw, 'utf8')
      const out = src.replace("const VERSION = 'dev'", `const VERSION = '${version}'`).replace('const PRECACHE = []', `const PRECACHE = ${JSON.stringify(urls)}`)
      if (out === src) throw new Error('sw.js: VERSION / PRECACHE placeholders not found')
      writeFileSync(sw, out)
    },
  }
}

export default defineConfig({
  base: '/app/',
  plugins: [react(), tailwindcss(), tokensStylesheet(), precacheList()],
  build: {
    outDir: '../frontend/app',
    emptyOutDir: true,
    // Libraries in their own long-cached files: a deploy then re-downloads only the app's own code.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/, priority: 30 },
            { name: 'data', test: /node_modules[\\/](@tanstack|zod|react-hook-form)[\\/]/, priority: 20 },
            { name: 'charts', test: /node_modules[\\/](recharts|d3-[^\\/]+|victory-vendor|internmap|decimal\.js-light)[\\/]/, priority: 25 },
            { name: 'pdf', test: /node_modules[\\/]pdfjs-dist[\\/]/, priority: 25 },
            { name: 'ui', test: /node_modules[\\/](@radix-ui|cmdk|lucide-react|i18next|react-i18next)[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
  server: { proxy: { '/api': 'http://localhost:8000' } },
  test: { environment: 'jsdom', globals: true, testTimeout: 15000, setupFiles: ['./src/test-setup.ts'] },
})
