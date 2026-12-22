'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import {
  Activity,
  Search,
  Package,
  PlusCircle,
  Image as ImageIcon,
  HardDrive,
  Users,
  Home,
  ShoppingBag,
  CloudUpload,
  Sheet,
  X,
  Command,
  ArrowRight,
  SunMoon,
} from 'lucide-react'
import { storefront } from '@/lib/storefront'
import { useTheme } from '@/components/providers/ThemeProvider'

interface CommandItem {
  id: string
  title: string
  subtitle: string
  icon: React.ComponentType<{ className?: string }>
  href?: string
  action?: 'theme'
  category: string
}

const COMMAND_ITEMS: CommandItem[] = [
  { id: 'dashboard', title: 'Dashboard', subtitle: 'Overview stats and recent drops', icon: Home, href: '/admin', category: 'Daily' },
  { id: 'catalog', title: 'Products', subtitle: 'Manage all 1-of-1 drops and status', icon: Package, href: '/admin/products', category: 'Daily' },
  { id: 'add-product', title: 'Add new drop', subtitle: 'Create a new product listing', icon: PlusCircle, href: '/admin/products/new', category: 'Action' },
  { id: 'quick-upload', title: 'Quick upload', subtitle: 'Capture photos + voice note draft', icon: CloudUpload, href: '/admin/quick-upload', category: 'Daily' },
  { id: 'tracking', title: 'Product tracking', subtitle: 'Follow uploads, Gemini review, drafts and publishing', icon: Package, href: '/admin/tracking', category: 'Daily' },
  { id: 'waitlist', title: 'Waitlist', subtitle: 'View buyers waiting for drops', icon: Users, href: '/admin/waitlist', category: 'Daily' },
  { id: 'sheets', title: 'Catalog import', subtitle: 'Sync Google Sheets & Drive drafts', icon: Sheet, href: '/admin/catalog', category: 'Tools' },
  { id: 'banners', title: 'Hero slides', subtitle: 'Edit homepage banner gallery', icon: ImageIcon, href: '/admin/banner', category: 'Tools' },
  { id: 'storage', title: 'Storage', subtitle: 'Optimize and clean image assets', icon: HardDrive, href: '/admin/storage', category: 'Tools' },
  { id: 'health', title: 'System health', subtitle: 'Check database, storage, sync and storefront status', icon: Activity, href: '/admin/health', category: 'Tools' },
  { id: 'theme', title: 'Toggle light / dark theme', subtitle: 'Switch appearance immediately', icon: SunMoon, action: 'theme', category: 'UI' },
  { id: 'public-shop', title: 'Open Storefront', subtitle: 'View live customer shop', icon: ShoppingBag, href: `${storefront}/shop`, category: 'External' },
]

export default function CommandPalette() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const router = useRouter()
  const { toggleTheme } = useTheme()

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((prev) => !prev)
      }
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  const filtered = COMMAND_ITEMS.filter(
    (item) =>
      item.title.toLowerCase().includes(query.toLowerCase()) ||
      item.subtitle.toLowerCase().includes(query.toLowerCase()) ||
      item.category.toLowerCase().includes(query.toLowerCase())
  )

  const changeQuery = (value: string) => {
    setQuery(value)
    setSelectedIndex(0)
  }

  const handleSelect = (item: CommandItem) => {
    setOpen(false)
    changeQuery('')
    if (item.action === 'theme') {
      toggleTheme()
      return
    }
    if (!item.href) return
    if (item.href.startsWith(storefront + '/')) {
      window.open(item.href, '_blank', 'noopener,noreferrer')
    } else {
      router.push(item.href)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!filtered.length) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex((prev) => (prev + 1) % filtered.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length)
    } else if (e.key === 'Enter' && filtered[selectedIndex]) {
      e.preventDefault()
      handleSelect(filtered[selectedIndex])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search commands"
        className="flex items-center gap-2.5 h-[38px] w-[38px] sm:w-auto sm:min-w-[240px] justify-center sm:justify-start px-0 sm:px-3 rounded-[10px] border border-border bg-card text-muted-foreground hover:text-foreground hover:border-foreground/20 transition-all active:scale-95 text-[13px]"
        title="Search Command Palette (Ctrl+K)"
      >
        <Search className="h-[15px] w-[15px] shrink-0" />
        <span className="hidden sm:inline font-medium">Jump to anything...</span>
        <kbd className="hidden sm:inline-flex items-center gap-0.5 ml-auto bg-secondary border border-border px-1.5 py-0.5 text-[10px] font-mono rounded-md text-muted-foreground font-semibold">
          <Command className="h-2.5 w-2.5" />K
        </kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[120] flex items-start justify-center pt-[12vh] px-4 bg-black/60 backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
            className="w-full max-w-xl bg-card border border-foreground/15 rounded-2xl shadow-2xl overflow-hidden acs-view-enter"
          >
            <div className="flex items-center gap-3 border-b border-border px-4 py-3.5">
              <Search className="h-4 w-4 text-muted-foreground shrink-0" />
              <input
                type="text"
                autoFocus
                name="command-search"
                aria-label="Search commands"
                value={query}
                onChange={(e) => changeQuery(e.target.value)}
                placeholder="Search pages, drops, or quick actions..."
                className="w-full bg-transparent text-[15px] text-foreground placeholder:text-muted-foreground outline-none"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close search"
                className="px-2 py-1 rounded-lg border border-border bg-secondary text-[11px] font-semibold text-muted-foreground hover:text-foreground"
              >
                Esc
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-2 space-y-0.5">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-[13px] text-muted-foreground">
                  No matching commands found
                </div>
              ) : (
                filtered.map((item, idx) => {
                  const Icon = item.icon
                  const isSelected = idx === selectedIndex
                  return (
                    <button
                      type="button"
                      key={item.id}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => handleSelect(item)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                        isSelected ? 'bg-secondary text-foreground' : 'hover:bg-secondary/60 text-foreground'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-[10px] grid place-items-center shrink-0 transition-colors ${
                            isSelected ? 'bg-[#cdf950] text-[#0e120d]' : 'bg-secondary text-muted-foreground'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-semibold truncate">{item.title}</p>
                          <p className="text-[11.5px] text-muted-foreground truncate">{item.subtitle}</p>
                        </div>
                      </div>
                      <ArrowRight className={`h-3.5 w-3.5 shrink-0 transition-opacity ${isSelected ? 'opacity-70' : 'opacity-0'}`} />
                    </button>
                  )
                })
              )}
            </div>

            <div className="border-t border-border px-4 py-2 bg-secondary/40 flex items-center justify-between text-[11px] font-medium text-muted-foreground">
              <span className="flex items-center gap-1"><X className="w-3 h-3 hidden" /> Use ↑ ↓ to navigate · Enter to open</span>
              <span>ESC</span>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
