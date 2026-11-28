import i18n from '../i18n'

/**
 * Test-only: registers `key|fr|en` lines (the add-i18n.mjs format) so a feature's tests can run
 * before its keys are merged into fr.json / en.json. Harmless once merged (same values).
 */
export function addKeys(lines: string) {
  for (const l of lines.split('\n').map((s) => s.trim()).filter(Boolean)) {
    const [k, fr, en] = l.split('|')
    i18n.addResource('fr', 'translation', k, fr)
    i18n.addResource('en', 'translation', k, en ?? fr)
  }
}
