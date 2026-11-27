export type Theme = 'dark' | 'light'

const dark = {
  bg: '#0E1318',
  surface: '#151C24',
  surface2: '#1C2530',
  surface3: '#263341',
  border: '#33414F',
  text: '#E8EEF4',
  muted: '#A3B0BD',
  placeholder: '#8A99A8',
  disabled: '#74838F',
  accent: '#2DD4BF',
  accentHover: '#5EEAD4',
  onAccent: '#04201C',
  accentBg: '#12353A',
  success: '#4ADE80',
  successBg: '#12301F',
  warning: '#FBBF24',
  warningBg: '#3A2D0E',
  danger: '#FF8A8A',
  dangerBg: '#3F1A1D',
  info: '#7DB4FF',
  infoBg: '#15294A',
}

const light: typeof dark = {
  bg: '#F3F5F8',
  surface: '#FFFFFF',
  surface2: '#EEF2F6',
  surface3: '#E1E7EE',
  border: '#B6C2CF',
  text: '#101A24',
  muted: '#4A5A6A',
  placeholder: '#5A6A7A',
  disabled: '#74828F',
  accent: '#0B6B63',
  accentHover: '#085650',
  onAccent: '#FFFFFF',
  accentBg: '#D5F0EC',
  success: '#166534',
  successBg: '#DCF5E4',
  warning: '#8A3B05',
  warningBg: '#FDEBC8',
  danger: '#B42318',
  dangerBg: '#FDE0DD',
  info: '#1D4ED8',
  infoBg: '#DDE8FD',
}

export type TokenName = keyof typeof dark
export const tokens: Record<Theme, Record<TokenName, string>> = { dark, light }

/** [foreground token, background token, minimum WCAG ratio] */
export const TEXT_PAIRS: [TokenName, TokenName, number][] = [
  ['text', 'bg', 7], ['text', 'surface', 7], ['text', 'surface2', 7], ['text', 'surface3', 4.5],
  ['muted', 'bg', 4.5], ['muted', 'surface', 4.5], ['muted', 'surface2', 4.5],
  ['placeholder', 'surface', 4.5], ['placeholder', 'surface2', 4.5],
  ['disabled', 'surface', 3], ['disabled', 'surface2', 3],
  ['accent', 'bg', 4.5], ['accent', 'surface', 4.5], ['accent', 'surface2', 4.5],
  ['onAccent', 'accent', 4.5], ['onAccent', 'accentHover', 4.5],
  ['accent', 'accentBg', 4.5],
  ['success', 'surface', 4.5], ['success', 'surface2', 4.5], ['success', 'successBg', 4.5],
  ['warning', 'surface', 4.5], ['warning', 'surface2', 4.5], ['warning', 'warningBg', 4.5],
  ['danger', 'surface', 4.5], ['danger', 'surface2', 4.5], ['danger', 'dangerBg', 4.5],
  ['info', 'surface', 4.5], ['info', 'surface2', 4.5], ['info', 'infoBg', 4.5],
  ['border', 'bg', 1.5],
]

const kebab = (s: string) => s.replace(/[A-Z0-9]/g, (c) => '-' + c.toLowerCase())

/** CSS custom properties for both themes, e.g. --c-surface-2. */
export function tokensCss(): string {
  const block = (t: Theme) =>
    `[data-theme="${t}"]{color-scheme:${t};${Object.entries(tokens[t])
      .map(([k, v]) => `--c-${kebab(k)}:${v}`)
      .join(';')}}`
  return block('dark') + block('light')
}
