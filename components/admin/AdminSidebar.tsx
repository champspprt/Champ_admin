'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Activity,
  LayoutDashboard,
  Users,
  Sheet,
  CloudUpload,
  HardDrive,
  Package,
  Radar,
  Image as ImageIcon,
  ArrowUpRight,
  ChevronLeft,
  Sun,
  Moon,
  Plus,
  LayoutGrid,
  X,
} from 'lucide-react'
import { storefront } from '@/lib/storefront'
import { useTheme } from '@/components/providers/ThemeProvider'
import AdminLogoutButton from './AdminLogoutButton'
import CommandPalette from './CommandPalette'
import ProcessNotifications from './ProcessNotifications'

const dailyLinks = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/products', label: 'Products', icon: Package },
  { href: '/admin/quick-upload', label: 'Quick upload', icon: CloudUpload },
  { href: '/admin/tracking', label: 'Pipeline', icon: Radar },
  { href: '/admin/waitlist', label: 'Waitlist', icon: Users },
]

const toolLinks = [
  { href: '/admin/catalog', label: 'Catalog import', icon: Sheet },
  { href: '/admin/banner', label: 'Hero slides', icon: ImageIcon },
  { href: '/admin/storage', label: 'Storage', icon: HardDrive },
  { href: '/admin/health', label: 'System health', icon: Activity },
]

function isRouteActive(pathname: string, href: string) {
  if (href === '/admin') return pathname === '/admin'
  return pathname === href || pathname.startsWith(`${href}/`)
}

export default function AdminSidebar({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { theme, toggleTheme } = useTheme()
  const [collapsed, setCollapsed] = useState(false)

  const navContainerRef = useRef<HTMLDivElement>(null)
  const pillRef = useRef<HTMLDivElement>(null)

  const updatePill = () => {
    const container = navContainerRef.current
    const pill = pillRef.current
    if (!container || !pill) return
    const activeEl = container.querySelector<HTMLElement>('[data-active="true"]')
    if (!activeEl) {
      pill.style.opacity = '0'
      return
    }
    pill.style.transform = `translateY(${activeEl.offsetTop}px)`
    pill.style.height = `${activeEl.offsetHeight}px`
    pill.style.opacity = '1'
  }

  useLayoutEffect(() => {
    updatePill()
  }, [pathname, collapsed])

  useEffect(() => {
    const timer = window.setTimeout(updatePill, 220)
    window.addEventListener('resize', updatePill)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', updatePill)
    }
  }, [collapsed])

  return (
    <div className="admin-ui min-h-dvh bg-background text-foreground">
      <div className="flex min-h-dvh">
        {/* Desktop Minimal Sidebar */}
        <aside
          aria-label="Primary navigation"
          className={`hidden lg:flex fixed inset-y-0 left-0 z-40 flex-col border-r border-border bg-background px-3 py-3.5 transition-[width] duration-200 ease-[var(--ease-out)] ${
            collapsed ? 'w-[68px]' : 'w-[228px]'
          }`}
        >
          <div className={`flex items-center pb-5 ${collapsed ? 'justify-center' : 'justify-between px-1.5'}`}>
            <Link href="/admin" className="inline-flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[#cdf950] text-[#0f120e] grid place-items-center font-display font-bold text-[10px] tracking-tighter shrink-0">
                ACS
              </div>
              {!collapsed && (
                <strong className="font-display text-[14.5px] font-semibold truncate">
                  Champ
                </strong>
              )}
            </Link>

            {!collapsed && (
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="w-6 h-6 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary grid place-items-center transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="mx-auto mb-3 w-7 h-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary grid place-items-center transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5 rotate-180" />
            </button>
          )}

          {/* Clean single-divider navigation */}
          <nav ref={navContainerRef} className="relative flex flex-col gap-0.5 flex-1" aria-label="Admin">
            <div
              ref={pillRef}
              aria-hidden="true"
              className="pointer-events-none absolute left-0 right-0 top-0 h-9 rounded-lg bg-secondary opacity-0 transition-[transform,opacity] duration-200 ease-[var(--ease-out)] will-change-transform"
            />

            {dailyLinks.map(({ href, label, icon: Icon }) => {
              const active = isRouteActive(pathname, href)
              return (
                <Link
                  key={href}
                  href={href}
                  prefetch
                  data-active={active}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? label : undefined}
                  className={`relative z-10 flex items-center h-9 rounded-lg text-[13px] transition-colors duration-150 ${
                    collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
                  } ${
                    active
                      ? 'text-foreground font-medium'
                      : 'text-muted-foreground hover:text-foreground font-normal'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!collapsed && <span className="truncate">{label}</span>}
                </Link>
              )
            })}

            <div className="my-2.5 mx-1 border-t border-border" />

            {toolLinks.map(({ href, label, icon: Icon }) => {
              const active = isRouteActive(pathname, href)
              return (
                <Link
                  key={href}
                  href={href}
                  prefetch
                  data-active={active}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? label : undefined}
                  className={`relative z-10 flex items-center h-9 rounded-lg text-[13px] transition-colors duration-150 ${
                    collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
                  } ${
                    active
                      ? 'text-foreground font-medium'
                      : 'text-muted-foreground hover:text-foreground font-normal'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!collapsed && <span className="truncate">{label}</span>}
                </Link>
              )
            })}
          </nav>

          {/* Footer */}
          <div className="mt-auto pt-3 border-t border-border flex flex-col gap-1.5">
            {!collapsed && (
              <Link
                href={storefront}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between h-9 px-2.5 rounded-lg text-[12.5px] font-medium text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              >
                <span>Storefront</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            )}
            <AdminLogoutButton compact={collapsed} />
          </div>
        </aside>

        {/* Main Column */}
        <div
          className={`flex-1 min-w-0 flex flex-col transition-[margin] duration-200 ease-[var(--ease-out)] ${
            collapsed ? 'lg:ml-[68px]' : 'lg:ml-[228px]'
          }`}
        >
          {/* Slim 56px Top Bar */}
          <header className="acs-glass sticky top-0 z-30 h-14 border-b border-border px-4 sm:px-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Link href="/admin" className="flex lg:hidden items-center gap-2 shrink-0">
                <div className="w-7 h-7 rounded-lg bg-[#cdf950] text-[#0f120e] grid place-items-center font-display font-bold text-[10px] tracking-tighter">
                  ACS
                </div>
              </Link>
              <CommandPalette />
            </div>

            <div className="flex items-center gap-1.5">
              <ProcessNotifications />
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle theme"
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="w-9 h-9 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary grid place-items-center transition-colors"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
              <Link
                href="/admin/products/new"
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg border border-border bg-card hover:bg-secondary text-[13px] font-medium text-foreground transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.2]" />
                <span className="hidden sm:inline">Add product</span>
              </Link>
            </div>
          </header>

          {/* Main Content */}
          <main className="store-width flex-1 px-4 sm:px-6 pt-6 sm:pt-8 pb-28 lg:pb-12">
            {children}
          </main>
        </div>
      </div>

      <MobileNavigation key={pathname} pathname={pathname} />
    </div>
  )
}

function MobileNavigation({ pathname }: { pathname: string }) {
  const [moreOpen, setMoreOpen] = useState(false)
  const moreActive = toolLinks.some((l) => isRouteActive(pathname, l.href))

  return (
    <>
      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="acs-glass lg:hidden fixed inset-x-0 bottom-0 h-[66px] pb-[env(safe-area-inset-bottom)] border-t border-border px-2 z-40 flex items-center justify-around"
      >
        <Link
          href="/admin"
          prefetch
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 h-12 rounded-lg text-[10px] font-medium transition-colors ${
            isRouteActive(pathname, '/admin') ? 'text-foreground' : 'text-muted-foreground'
          }`}
        >
          <LayoutDashboard className="w-[18px] h-[18px]" />
          <span>Home</span>
        </Link>

        <Link
          href="/admin/products"
          prefetch
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 h-12 rounded-lg text-[10px] font-medium transition-colors ${
            isRouteActive(pathname, '/admin/products') ? 'text-foreground' : 'text-muted-foreground'
          }`}
        >
          <Package className="w-[18px] h-[18px]" />
          <span>Drops</span>
        </Link>

        <Link
          href="/admin/quick-upload"
          prefetch
          aria-label="Quick upload"
          className="w-11 h-11 rounded-xl bg-[#cdf950] text-[#0f120e] grid place-items-center shrink-0 mx-1 transition-opacity active:opacity-80"
        >
          <Plus className="w-5 h-5 stroke-[2.2]" />
        </Link>

        <Link
          href="/admin/waitlist"
          prefetch
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 h-12 rounded-lg text-[10px] font-medium transition-colors ${
            isRouteActive(pathname, '/admin/waitlist') ? 'text-foreground' : 'text-muted-foreground'
          }`}
        >
          <Users className="w-[18px] h-[18px]" />
          <span>Waitlist</span>
        </Link>

        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 h-12 rounded-lg text-[10px] font-medium transition-colors ${
            moreOpen || moreActive ? 'text-foreground' : 'text-muted-foreground'
          }`}
        >
          {moreOpen ? <X className="w-[18px] h-[18px]" /> : <LayoutGrid className="w-[18px] h-[18px]" />}
          <span>More</span>
        </button>
      </nav>

      {/* Mobile More Sheet */}
      {moreOpen && (
        <>
          <div
            className="lg:hidden fixed inset-0 z-[38] bg-black/30"
            onClick={() => setMoreOpen(false)}
          />
          <div className="lg:hidden fixed left-3 right-3 bottom-[max(74px,calc(env(safe-area-inset-bottom)+68px))] z-[42] bg-card border border-border rounded-2xl p-2.5 shadow-lg acs-view-enter space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <Link
                href="/admin/tracking"
                prefetch
                onClick={() => setMoreOpen(false)}
                className={`col-span-2 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-[12px] font-medium transition-colors border border-border ${
                  isRouteActive(pathname, '/admin/tracking') ? 'bg-secondary text-foreground' : 'text-foreground hover:bg-secondary/60'
                }`}
              >
                <Radar className="w-4 h-4" />
                <span>Pipeline tracking</span>
              </Link>
              {toolLinks.map(({ href, label, icon: Icon }) => {
                const active = isRouteActive(pathname, href)
                return (
                  <Link
                    key={href}
                    href={href}
                    prefetch
                    onClick={() => setMoreOpen(false)}
                    className={`flex flex-col items-center gap-1.5 py-3 px-2 rounded-xl text-[11px] font-medium transition-colors ${
                      active ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-secondary/60'
                    }`}
                  >
                    <Icon className="w-[18px] h-[18px]" />
                    <span className="truncate max-w-full">{label.replace(' import', '').replace('Hero ', '')}</span>
                  </Link>
                )
              })}
            </div>
            <div className="flex items-center gap-2 pt-2 border-t border-border">
              <Link
                href={storefront}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMoreOpen(false)}
                className="flex-1 flex items-center justify-center gap-1.5 h-9 rounded-lg border border-border text-xs font-medium"
              >
                <span>Storefront</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
              <div className="flex-1">
                <AdminLogoutButton />
              </div>
            </div>
          </div>
        </>
      )}
    </>
  )
}
