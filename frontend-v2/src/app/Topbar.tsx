import * as Popover from '@radix-ui/react-popover'
import { ChevronDown, KeyRound, LogOut, Menu, Moon, Search, ShieldCheck, Sun } from 'lucide-react'
import { useState } from 'react'
import { LogoutConfirm } from '../components/ConfirmLogout'
import { InstallApp } from '../components/InstallApp'
import { NotificationBell } from './NotificationBell'
import { chooseLang } from '../lib/lang'
import { useT, LANGS, LANG_LABEL } from '../i18n'
import { useTheme } from '../lib/themeContext'

/** Initials for the avatar: "Sami Ben Ali" → "SB"; nothing → "". */
const initials = (name?: string) => (name ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toLocaleUpperCase()).join('')

export function Topbar({ userName, role, onOpenPalette, onLogout, onOpenNav, onChangePassword, onOpenMfa }: { userName?: string; role?: string; onOpenPalette: () => void; onLogout?: () => void; onOpenNav?: () => void; onChangePassword?: () => void; onOpenMfa?: () => void }) {
  const { t } = useT()
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 sm:gap-3 sm:px-4">
      {onOpenNav && (
        <button type="button" onClick={onOpenNav} aria-label={t('nav.openMenu')} className="rounded-md border border-line p-2 text-muted hover:text-fg lg:hidden"><Menu size={18} /></button>
      )}
      <button
        type="button"
        onClick={onOpenPalette}
        aria-label={t('palette.placeholder')}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-surface-2 px-3 py-2 text-start text-muted hover:border-accent sm:max-w-md"
      >
        <Search size={16} aria-hidden className="shrink-0" />
        <span className="flex-1 truncate">{t('palette.placeholder')}</span>
        <kbd className="hidden rounded border border-line px-1.5 text-xs sm:inline">Ctrl K</kbd>
      </button>
      <div className="ms-auto flex shrink-0 items-center gap-2">
        <NotificationBell role={role} />
        <UserMenu userName={userName} role={role} onLogout={onLogout} onChangePassword={onChangePassword} onOpenMfa={onOpenMfa} />
      </div>
    </header>
  )
}

/** Avatar button opening the personal menu: who is signed in, language, theme, password, sign out. */
function UserMenu({ userName, role, onLogout, onChangePassword, onOpenMfa }: { userName?: string; role?: string; onLogout?: () => void; onChangePassword?: () => void; onOpenMfa?: () => void }) {
  const { t, i18n } = useT()
  const { resolved, setTheme } = useTheme()
  const lang = i18n.language
  const roleKey = role ? `usr.role.${role.toUpperCase()}` : ''
  const roleLabel = roleKey && i18n.exists(roleKey) ? t(roleKey) : ''
  const item = 'flex w-full items-center gap-3 rounded-md px-3 py-2 text-start hover:bg-surface-3'
  const [menu, setMenu] = useState(false)
  const [confirm, setConfirm] = useState(false)
  return (
    <>
    <Popover.Root open={menu} onOpenChange={setMenu}>
      <Popover.Trigger asChild>
        <button type="button" aria-label={t('user.menu')} className="flex items-center gap-2 rounded-full border border-line py-1 pe-2 ps-1 hover:border-accent data-[state=open]:border-accent">
          <span aria-hidden className="grid size-8 place-items-center rounded-full bg-brand text-xs font-bold text-white">
            {initials(userName) || <span className="size-2 rounded-full bg-white" />}
          </span>
          {userName && <span className="hidden max-w-32 truncate text-sm font-medium sm:inline">{userName}</span>}
          <ChevronDown size={14} aria-hidden className="text-muted" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} className="anim-scale-in z-50 w-64 rounded-xl border border-line bg-surface-2 p-2 text-fg shadow-2xl">
          {(userName || roleLabel) && (
            <div className="mb-1 border-b border-line px-3 pt-1 pb-3">
              {userName && <p className="truncate font-semibold">{userName}</p>}
              {roleLabel && <p className="text-sm text-muted">{roleLabel}</p>}
            </div>
          )}
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-sm text-muted">{t('common.language')}</span>
            <div role="group" aria-label={t('common.language')} className="flex overflow-hidden rounded-md border border-line">
              {LANGS.map((l) => (
                <button key={l} type="button" aria-pressed={lang === l} onClick={() => chooseLang(l)}
                  className={`px-2.5 py-1 text-xs font-semibold ${lang === l ? 'bg-accent text-on-accent' : 'text-muted hover:text-fg'}`}>
                  <span lang={l}>{LANG_LABEL[l]}</span>
                </button>
              ))}
            </div>
          </div>
          <button type="button" className={item} onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')}
            aria-label={resolved === 'dark' ? t('common.theme.dark') : t('common.theme.light')}>
            {resolved === 'dark' ? <Moon size={16} aria-hidden /> : <Sun size={16} aria-hidden />}
            <span className="flex-1">{t('user.theme')}</span>
            <span className="text-sm text-muted">{resolved === 'dark' ? t('common.theme.dark') : t('common.theme.light')}</span>
          </button>
          <InstallApp className={item} />
          {onChangePassword && (
            <Popover.Close asChild>
              <button type="button" className={item} onClick={onChangePassword}><KeyRound size={16} aria-hidden />{t('password.change')}</button>
            </Popover.Close>
          )}
          {onOpenMfa && (
            <Popover.Close asChild>
              <button type="button" className={item} onClick={onOpenMfa}><ShieldCheck size={16} aria-hidden />{t('mfa.menu')}</button>
            </Popover.Close>
          )}
          {onLogout && (
            <button type="button" className={`${item} mt-1 border-t border-line pt-2.5 text-danger hover:bg-danger-bg`} onClick={() => { setMenu(false); setConfirm(true) }}>
              <LogOut size={16} aria-hidden />{t('common.logout')}
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
    {onLogout && <LogoutConfirm open={confirm} onOpenChange={setConfirm} onLogout={onLogout} />}
    </>
  )
}
