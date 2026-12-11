import * as Popover from '@radix-ui/react-popover'
import { Download, Share, SquarePlus } from 'lucide-react'
import { useT } from '../i18n'
import { promptInstall, useInstallState } from '../lib/pwa'

/** "Install the app" button: the browser's install dialog on Android/computer,
 *  step-by-step help on iPhone/iPad. Hidden once installed or where the browser cannot install. */
export function InstallApp({ className = '' }: { className?: string }) {
  const { t } = useT()
  const state = useInstallState()
  if (state === 'installed' || state === 'unavailable') return null
  const label = <><Download size={16} aria-hidden />{t('install.button')}</>
  if (state === 'prompt') {
    return <button type="button" className={className} onClick={() => { void promptInstall() }}>{label}</button>
  }
  return (
    <Popover.Root>
      <Popover.Trigger asChild><button type="button" className={className}>{label}</button></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={8} collisionPadding={12} className="anim-scale-in z-50 w-72 rounded-xl border border-line bg-surface-2 p-4 text-sm text-fg shadow-2xl">
          <p className="mb-3 font-semibold">{t('install.iosTitle')}</p>
          <ol className="space-y-2">
            <li className="flex items-start gap-2"><span className="font-semibold">1.</span><span>{t('install.iosStep1')} <Share size={14} aria-hidden className="inline align-[-2px]" /></span></li>
            <li className="flex items-start gap-2"><span className="font-semibold">2.</span><span>{t('install.iosStep2')} <SquarePlus size={14} aria-hidden className="inline align-[-2px]" /></span></li>
            <li className="flex items-start gap-2"><span className="font-semibold">3.</span><span>{t('install.iosStep3')}</span></li>
          </ol>
          <p className="mt-3 text-xs text-muted">{t('install.iosNote')}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
