'use client'

import { useState, type ReactNode } from 'react'
import { Database, HardDrive } from 'lucide-react'

export default function StorageTabs({
  vercelContent,
  supabaseContent,
  vercelCount,
  supabaseCount,
}: {
  vercelContent: ReactNode
  supabaseContent: ReactNode
  vercelCount: number
  supabaseCount: number
}) {
  const [tab, setTab] = useState<'vercel' | 'supabase'>('vercel')

  return (
    <div className="space-y-5">
      <div
        role="tablist"
        aria-label="Storage provider"
        className="inline-flex p-1 rounded-xl bg-secondary border border-border gap-1"
      >
        <button
          role="tab"
          type="button"
          aria-selected={tab === 'vercel'}
          onClick={() => setTab('vercel')}
          className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-lg text-[13px] font-medium transition-colors ${
            tab === 'vercel'
              ? 'bg-card text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <HardDrive className="w-3.5 h-3.5" />
          <span>Vercel Blob</span>
          <span className="font-mono-num text-[11px] opacity-65">{vercelCount}</span>
        </button>

        <button
          role="tab"
          type="button"
          aria-selected={tab === 'supabase'}
          onClick={() => setTab('supabase')}
          className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-lg text-[13px] font-medium transition-colors ${
            tab === 'supabase'
              ? 'bg-card text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Database className="w-3.5 h-3.5" />
          <span>Supabase</span>
          <span className="font-mono-num text-[11px] opacity-65">{supabaseCount}</span>
        </button>
      </div>

      <div className="acs-view-enter" key={tab}>
        {tab === 'vercel' ? vercelContent : supabaseContent}
      </div>
    </div>
  )
}
