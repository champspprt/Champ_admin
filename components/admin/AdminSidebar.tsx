'use client'

import { storefront } from '@/lib/storefront'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { LayoutDashboard, Users, Sheet, CloudUpload, HardDrive, Package, Image, ArrowUpRight } from 'lucide-react'
import AdminLogoutButton from './AdminLogoutButton'
import CommandPalette from './CommandPalette'

const navLinks = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/quick-upload', label: 'Quick upload', icon: CloudUpload },
  { href: '/admin/catalog', label: 'Catalog import', icon: Sheet },
  { href: '/admin/products', label: 'Products', icon: Package },
  { href: '/admin/banner', label: 'Hero slides', icon: Image },
  { href: '/admin/storage', label: 'Storage', icon: HardDrive },
  { href: '/admin/waitlist', label: 'Waitlist', icon: Users },
]

export default function AdminSidebar() {
  const pathname = usePathname()
  return <header className="border-b border-border">
    <div className="store-width">
      <div className="flex items-center justify-between gap-2 h-16 md:h-20">
        <Link href="/admin" className="flex items-center gap-4">
          <img src="/logo.png" alt="ACS" className="h-8 w-[74px] md:w-[95px] object-cover invert dark:invert-0"/>
          <span className="hidden md:block text-xs uppercase tracking-widest font-bold">Store admin</span>
        </Link>
        <div className="flex items-center gap-2 sm:gap-4">
          <CommandPalette/>
          <Link className="inline-flex items-center gap-1 text-sm font-semibold" href={storefront} target="_blank" rel="noopener noreferrer">Storefront <ArrowUpRight size={15}/></Link>
          <div><AdminLogoutButton/></div>
        </div>
      </div>
      <nav className="flex flex-wrap gap-1.5 pb-4" aria-label="Admin">
        {navLinks.map(({href,label,icon:Icon})=>{
          const active = pathname===href || (href!=='/admin' && pathname.startsWith(href+'/'))
          return <Link href={href} key={href} aria-current={active?'page':undefined}
            className={`rounded-lg inline-flex items-center gap-2 text-[13px] sm:text-sm p-2 sm:px-4 sm:py-3 ${active?'bg-foreground text-background':'hover:bg-secondary'}`}>
            <Icon size={16}/>{label}
          </Link>
        })}
      </nav>
    </div>
  </header>
}
