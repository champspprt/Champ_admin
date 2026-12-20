'use client'

import { storefront } from '@/lib/storefront'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import {
  Search,
  Package,
  PlusCircle,
  Image as ImageIcon,
  HardDrive,
  Users,
  Home,
  ShoppingBag,
  CloudUpload,
  X,
  Command
} from 'lucide-react'

interface CommandItem {
  id: string
  title: string
  subtitle: string
  icon: any
  href: string
  category: string
}

const COMMAND_ITEMS: CommandItem[] = [
  {
    id: 'dashboard',
    title: 'Admin Dashboard',
    subtitle: 'Overview stats and sales metrics',
    icon: Home,
    href: '/admin',
    category: 'Navigation'
  },
  {
    id: 'quick-upload',
    title: 'Quick upload',
    subtitle: 'Capture product photos and a voice note for Gemini',
    icon: CloudUpload,
    href: '/admin/quick-upload',
    category: 'Actions'
  },
  {
    id: 'catalog',
    title: 'Inventory Catalog',
    subtitle: 'Manage all 1-of-1 products and drops',
    icon: Package,
    href: '/admin/products',
    category: 'Navigation'
  },
  {
    id: 'add-product',
    title: 'Create New Drop',
    subtitle: 'Add a new piece to the catalog',
    icon: PlusCircle,
    href: '/admin/products/new',
    category: 'Actions'
  },
  {
    id: 'banners',
    title: 'Hero Banner Manager',
    subtitle: 'Edit homepage hero slide gallery',
    icon: ImageIcon,
    href: '/admin/banner',
    category: 'Navigation'
  },
  {
    id: 'storage',
    title: 'Storage & Image Compression',
    subtitle: 'Optimize image files and clean storage',
    icon: HardDrive,
    href: '/admin/storage',
    category: 'Tools'
  },
  {
    id: 'waitlist',
    title: 'Customer Waitlist Inquiries',
    subtitle: 'View waitlisted buyers for sold-out drops',
    icon: Users,
    href: '/admin/waitlist',
    category: 'Navigation'
  },
  {
    id: 'public-shop',
    title: 'Public Shop Storefront',
    subtitle: 'Open live customer shop page',
    icon: ShoppingBag,
    href: `${storefront}/shop`,
    category: 'External'
  }
]

export default function CommandPalette() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const router = useRouter()

  // Handle Cmd+K / Ctrl+K keyboard shortcut
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        setOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Filter items
  const filtered = COMMAND_ITEMS.filter(
    (item) =>
      item.title.toLowerCase().includes(query.toLowerCase()) ||
      item.subtitle.toLowerCase().includes(query.toLowerCase()) ||
      item.category.toLowerCase().includes(query.toLowerCase())
  )

  useEffect(() => {
    setSelectedIndex(0)
  }, [query])

  const handleSelect = (href: string) => {
    setOpen(false)
    setQuery('')
    if (href.startsWith(storefront + '/')) window.open(href, '_blank', 'noopener,noreferrer')
    else router.push(href)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex((prev) => (prev + 1) % (filtered.length || 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex((prev) => (prev - 1 + filtered.length) % (filtered.length || 1))
    } else if (e.key === 'Enter' && filtered[selectedIndex]) {
      e.preventDefault()
      handleSelect(filtered[selectedIndex].href)
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <>
      {/* Quick Search Button in Header */}
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 bg-secondary/15 border border-border/25 px-3 py-1.5 rounded-sm hover:border-foreground/30 transition-all text-foreground/60 hover:text-foreground cursor-pointer text-xs min-h-[36px]"
        title="Search Command Palette (Ctrl+K)"
      >
        <Search className="h-3.5 w-3.5" />
        <span className="hidden sm:inline text-[11px] font-semibold">Quick Jump...</span>
        <kbd className="hidden sm:inline-flex items-center gap-0.5 bg-background border border-border/30 px-1.5 py-0.5 text-[9px] font-mono rounded text-foreground/60 font-bold">
          <Command className="h-2.5 w-2.5" /> K
        </kbd>
      </button>

      {/* Modal Dialog */}
      {open && (
        <div className="fixed inset-0 z-[120] flex items-start justify-center pt-16 sm:pt-24 p-3 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div
            className="fixed inset-0"
            onClick={() => setOpen(false)}
          />

          <div
            onKeyDown={handleKeyDown}
            className="relative w-full max-w-xl bg-background border border-border/30 rounded-md shadow-2xl overflow-hidden my-auto z-10 space-y-0"
          >
            {/* Input Search Header */}
            <div className="flex items-center border-b border-border/20 px-4 py-3 bg-secondary/10">
              <Search className="h-4 w-4 text-foreground/45 mr-3 flex-shrink-0" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type a command or jump to page... (e.g. Products, Waitlist)"
                className="w-full bg-transparent text-sm sm:text-xs text-foreground placeholder:text-foreground/40 outline-none font-medium min-h-[38px]"
              />
              <button
                onClick={() => setOpen(false)}
                className="p-1 hover:bg-secondary/40 rounded-sm text-foreground/50 hover:text-foreground cursor-pointer min-h-[32px] min-w-[32px] flex items-center justify-center ml-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Command Results */}
            <div className="max-h-[60vh] overflow-y-auto p-2 divide-y divide-border/10">
              {filtered.length === 0 ? (
                <div className="py-8 text-center text-xs text-foreground/45 font-bold uppercase tracking-wider">
                  No matching admin actions found
                </div>
              ) : (
                filtered.map((item, idx) => {
                  const Icon = item.icon
                  const isSelected = idx === selectedIndex

                  return (
                    <div
                      key={item.id}
                      onClick={() => handleSelect(item.href)}
                      className={`flex items-center justify-between p-3 rounded-sm cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-foreground text-background font-semibold'
                          : 'hover:bg-secondary/20 text-foreground'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`p-2 rounded-sm ${
                            isSelected ? 'bg-background text-foreground' : 'bg-secondary/20 text-foreground/70'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold uppercase tracking-wider truncate">
                            {item.title}
                          </p>
                          <p
                            className={`text-[10px] truncate ${
                              isSelected ? 'text-background/80' : 'text-foreground/50'
                            }`}
                          >
                            {item.subtitle}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-sm flex-shrink-0 ml-2 ${
                          isSelected ? 'bg-background/20 text-background' : 'bg-secondary/20 text-foreground/50'
                        }`}
                      >
                        {item.category}
                      </span>
                    </div>
                  )
                })
              )}
            </div>

            {/* Footer Hint */}
            <div className="border-t border-border/15 px-4 py-2 bg-secondary/5 flex items-center justify-between text-[9px] font-bold uppercase tracking-widest text-foreground/45">
              <span>Use ↑ ↓ to navigate, Enter to select</span>
              <span>ESC to close</span>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
