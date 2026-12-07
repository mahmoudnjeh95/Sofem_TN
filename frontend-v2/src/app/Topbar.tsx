import { KeyRound, LogOut, Menu, Moon, Search, Sun } from 'lucide-react'
import { useT, setLang } from '../i18n'
import { useTheme } from '../lib/themeContext'

export function Topbar({ userName, onOpenPalette, onLogout, onOpenNav, onChangePassword }: { userName?: string; onOpenPalette: () => void; onLogout?: () => void; onOpenNav?: () => void; onChangePassword?: () => void }) {
  const { t, i18n } = useT()
  const { resolved, setTheme } = useTheme()
  const lang = i18n.language
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 sm:gap-3 sm:px-4">
      {onOpenNav && (
        <button type="button" onClick={onOpenNav} aria-label={t('nav.openMenu')} className="rounded-md border border-line p-2 text-muted hover:text-fg lg:hidden"><Menu size={18} /></button>
      )}
      <button
        type="button"
        onClick={onOpenPalette}
        aria-label={t('palette.placeholder')}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-surface-2 px-3 py-2 text-left text-muted hover:border-accent sm:max-w-md"
      >
        <Search size={16} aria-hidden />
        <span className="hidden flex-1 truncate sm:inline">{t('palette.placeholder')}</span>
        <kbd className="hidden rounded border border-line px-1.5 text-xs sm:inline">Ctrl K</kbd>
      </button>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <div role="group" aria-label={t('common.language')} className="flex overflow-hidden rounded-md border border-line">
          {(['fr', 'en'] as const).map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={lang === l}
              onClick={() => setLang(l)}
              className={`px-2.5 py-1.5 text-xs font-semibold ${lang === l ? 'bg-accent text-on-accent' : 'text-muted hover:text-fg'}`}
            >
              {l.toUpperCase()}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')}
          aria-label={resolved === 'dark' ? t('common.theme.dark') : t('common.theme.light')}
          className="rounded-md border border-line p-2 text-muted hover:text-fg"
        >
          {resolved === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
        </button>
        {userName && <span className="hidden rounded-full bg-accent-bg px-3 py-1 text-sm font-medium text-accent sm:inline">{userName}</span>}
        {onChangePassword && (
          <button type="button" aria-label={t('password.change')} title={t('password.change')} onClick={onChangePassword} className="rounded-md border border-line p-2 text-muted hover:text-fg"><KeyRound size={16} /></button>
        )}
        {onLogout && (
          <button type="button" aria-label={t('common.logout')} title={t('common.logout')} onClick={onLogout} className="rounded-md border border-line p-2 text-muted hover:text-fg"><LogOut size={16} /></button>
        )}
      </div>
    </header>
  )
}
