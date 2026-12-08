import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDown, ArrowRight, BarChart3, ClipboardCheck, Cog, FileText, Package, Receipt, ShieldCheck,
  ShoppingCart, Truck, Wallet, Wrench, Factory,
} from 'lucide-react'
import { useT } from '../i18n'
import { useAuth } from '../auth/authContext'
import { LangSwitch } from '../auth/PasswordFields'
import { Gear, IndustrialBackdrop } from '../components/brand/Gear'
import { prefersReducedMotion, useReveal } from '../lib/motion'
import { capFirst } from '../lib/format'

const YEAR = new Date().getFullYear()
const logoSrc = `${import.meta.env.BASE_URL}sofem-logo.png`

const STEPS = [
  { id: 'quote', icon: FileText },
  { id: 'order', icon: ShoppingCart },
  { id: 'production', icon: Factory },
  { id: 'quality', icon: ClipboardCheck },
  { id: 'delivery', icon: Truck },
  { id: 'invoice', icon: Receipt },
] as const

const MODULES = [
  { id: 'production', icon: Cog, tone: 'text-accent' },
  { id: 'quality', icon: ShieldCheck, tone: 'text-success' },
  { id: 'stock', icon: Package, tone: 'text-info' },
  { id: 'finance', icon: Wallet, tone: 'text-warning' },
  { id: 'maintenance', icon: Wrench, tone: 'text-brand' },
  { id: 'analytics', icon: BarChart3, tone: 'text-accent' },
] as const

/** Public landing page: company identity (logo, industry), what the platform covers, and the way in. */
export function WelcomePage() {
  const { t } = useT()
  const { session } = useAuth()
  const cta = session
    ? { to: session.role?.toUpperCase() === 'OPERATOR' ? '/operator' : '/', label: t('welcome.ctaApp') }
    : { to: '/login', label: t('welcome.cta') }

  return (
    <div className="min-h-full bg-steel text-white">
      {/* Hero */}
      <header className="relative isolate flex min-h-[100svh] flex-col overflow-hidden">
        <IndustrialBackdrop />
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,rgb(227_38_47/0.18),transparent_60%)]" />
        <nav className="relative z-10 flex items-center justify-between px-6 py-5 sm:px-10">
          <div className="flex items-center gap-3">
            <img src={logoSrc} alt="SOFEM" className="h-10 w-auto rounded-md bg-white p-1" />
            <span className="hidden text-sm font-semibold tracking-[0.2em] text-white/80 sm:inline">SOFEM</span>
          </div>
          <div className="flex items-center gap-3">
            <LangSwitch dark />
            <Link to={cta.to} className="hidden rounded-md border border-white/20 px-4 py-2 text-sm font-semibold hover:border-white/50 sm:inline-block">{cta.label}</Link>
          </div>
        </nav>

        <div className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 items-center gap-12 px-6 pb-16 sm:px-10 lg:grid-cols-[1.2fr_1fr]">
          <div className="stagger">
            <p className="text-sm font-semibold tracking-[0.3em] text-brand-light uppercase">{t('welcome.kicker')}</p>
            <h1 className="mt-4 text-4xl leading-[1.1] font-semibold tracking-tight sm:text-6xl">{t('welcome.title')}</h1>
            <p className="mt-5 text-xl text-white/85 sm:text-2xl">{t('welcome.headline')}</p>
            <p className="mt-4 max-w-xl text-white/65">{t('welcome.text')}</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to={cta.to} className="group inline-flex items-center gap-2 rounded-md bg-brand px-6 py-3 font-semibold text-white shadow-lg shadow-brand/25 transition hover:brightness-110">
                {cta.label}
                <ArrowRight size={18} className="transition-transform group-hover:translate-x-1" aria-hidden />
              </Link>
              <a href="#flow" className="inline-flex items-center gap-2 rounded-md border border-white/20 px-5 py-3 font-medium text-white/85 hover:border-white/50">
                {t('welcome.discover')} <ArrowDown size={16} aria-hidden />
              </a>
            </div>
            <p className="mt-6 flex items-center gap-2 text-sm text-white/55"><ShieldCheck size={16} aria-hidden />{t('welcome.secure')}</p>
          </div>

          <HeroEmblem />
        </div>
        <TunisClock />
      </header>

      {/* Order journey */}
      <section id="flow" className="relative border-t border-white/10 bg-[#0D141B] px-6 py-20 sm:px-10">
        <Reveal className="mx-auto max-w-6xl">
          <h2 className="text-3xl font-semibold tracking-tight">{t('welcome.flowTitle')}</h2>
          <p className="mt-2 max-w-2xl text-white/65">{t('welcome.flowText')}</p>
          <ProcessFlow />
        </Reveal>
      </section>

      {/* Modules */}
      <section className="px-6 py-20 sm:px-10">
        <div className="mx-auto max-w-6xl">
          <Reveal><h2 className="text-3xl font-semibold tracking-tight">{t('welcome.modulesTitle')}</h2></Reveal>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map((m, i) => (
              <Reveal key={m.id} delay={i * 70}>
                <article className="lift h-full rounded-xl border border-white/10 bg-white/[0.03] p-6 hover:border-white/25">
                  <m.icon size={26} className={m.tone} aria-hidden />
                  <h3 className="mt-4 text-lg font-semibold">{t(`welcome.mod.${m.id}`)}</h3>
                  <p className="mt-1.5 text-sm text-white/65">{t(`welcome.mod.${m.id}Desc`)}</p>
                </article>
              </Reveal>
            ))}
          </div>
          <Reveal className="mt-14 flex flex-col items-center gap-4 rounded-2xl border border-white/10 bg-gradient-to-r from-brand/15 via-transparent to-accent/10 p-8 text-center sm:flex-row sm:justify-between sm:text-left">
            <div className="flex items-center gap-4">
              <img src={logoSrc} alt="" className="size-14 rounded-full bg-white object-contain p-1" />
              <p className="text-lg font-medium">{t('welcome.headline')}</p>
            </div>
            <Link to={cta.to} className="inline-flex shrink-0 items-center gap-2 rounded-md bg-brand px-6 py-3 font-semibold hover:brightness-110">
              {cta.label}<ArrowRight size={18} aria-hidden />
            </Link>
          </Reveal>
        </div>
      </section>

      <footer className="border-t border-white/10 px-6 py-6 text-center text-sm text-white/45 sm:px-10">
        © {YEAR} {t('welcome.footer')}
      </footer>
    </div>
  )
}

function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useReveal<HTMLDivElement>()
  return <div ref={ref} className={`reveal ${className}`} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>{children}</div>
}

/** The logo inside meshing gears — the company's own emblem, set in motion. */
function HeroEmblem() {
  return (
    <div aria-hidden className="relative mx-auto hidden aspect-square w-full max-w-md anim-scale-in lg:block">
      <div className="absolute inset-[6%] rounded-full border border-white/10" />
      <div className="absolute inset-[16%] rounded-full border border-dashed border-white/15" style={{ animation: 'gear-spin 90s linear infinite' }} />
      <Gear size={360} teeth={24} speed={40} className="absolute inset-0 m-auto text-brand/25" />
      <Gear size={150} teeth={12} speed={-16.7} className="absolute -top-2 -right-2 text-white/15" />
      <Gear size={110} teeth={9} speed={-12.5} className="absolute bottom-2 -left-2 text-accent/30" />
      <div className="absolute inset-0 m-auto size-44 overflow-hidden rounded-full bg-white p-6 shadow-[0_0_80px_-10px_rgb(227_38_47/0.6)]">
        <img src={logoSrc} alt="" className="size-full object-contain" />
      </div>
    </div>
  )
}

/** Quote → … → invoice. The active step moves along the line so the flow reads at a glance. */
function ProcessFlow() {
  const { t } = useT()
  const [active, setActive] = useState(0)
  useEffect(() => {
    if (prefersReducedMotion()) return
    const id = setInterval(() => setActive((a) => (a + 1) % STEPS.length), 1800)
    return () => clearInterval(id)
  }, [])
  return (
    <ol className="relative mt-12 grid gap-6 sm:grid-cols-3 lg:grid-cols-6">
      <svg aria-hidden className="absolute top-7 right-[8%] left-[8%] hidden h-1 w-[84%] lg:block" preserveAspectRatio="none" viewBox="0 0 100 2">
        <line x1="0" y1="1" x2="100" y2="1" stroke="rgb(255 255 255 / .18)" strokeWidth="2" className="flow-line" vectorEffect="non-scaling-stroke" />
      </svg>
      {STEPS.map((s, i) => {
        const on = i === active
        const done = i < active
        return (
          <li key={s.id} className="relative flex flex-col items-center text-center" aria-current={on ? 'step' : undefined}>
            <span className={`relative z-10 grid size-14 place-items-center rounded-full border-2 transition-all duration-500 ${on ? 'scale-110 border-brand bg-brand text-white shadow-lg shadow-brand/40' : done ? 'border-accent/60 bg-[#0D141B] text-accent' : 'border-white/20 bg-[#0D141B] text-white/60'}`}>
              <s.icon size={22} aria-hidden />
            </span>
            <span className="mt-3 text-xs font-semibold text-white/40">{String(i + 1).padStart(2, '0')}</span>
            <h3 className={`mt-0.5 font-semibold transition-colors ${on ? 'text-white' : 'text-white/80'}`}>{t(`welcome.step.${s.id}`)}</h3>
            <p className="mt-1 text-sm text-white/55">{t(`welcome.step.${s.id}Desc`)}</p>
          </li>
        )
      })}
    </ol>
  )
}

/** Live Tunis time: the business time zone used for every date in the application. */
function TunisClock() {
  const { t, i18n } = useT()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  const locale = i18n.language === 'en' ? 'en-GB' : 'fr-FR'
  const time = now.toLocaleTimeString(locale, { timeZone: 'Africa/Tunis', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const date = now.toLocaleDateString(locale, { timeZone: 'Africa/Tunis', weekday: 'long', day: 'numeric', month: 'long' })
  return (
    <div className="relative z-10 mx-auto mb-8 flex items-center gap-3 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-white/70 backdrop-blur">
      <span className="size-2 rounded-full bg-success pulse-ring" aria-hidden />
      <span>{t('welcome.clock')}</span>
      <span className="num font-semibold text-white" aria-live="off">{time}</span>
      <span className="hidden sm:inline">· {capFirst(date)}</span>
    </div>
  )
}
