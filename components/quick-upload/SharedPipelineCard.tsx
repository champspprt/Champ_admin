'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, RefreshCw, Smartphone } from 'lucide-react'

type Counts = {
  total: number
  uploading: number
  gemini: number
  sheet: number
  draft: number
  live: number
  issue: number
}

type RecentItem = {
  code: string
  title: string
  stage: string
  label: string
  sourceDevice: string
  photoCount: number
  hasVoice: boolean
  issue: string
  stuckHint: string
  productId: string
  updatedAt: number
}

const DOT_COLOR: Record<string, string> = {
  queued: 'bg-muted-foreground/60',
  uploading: 'bg-sky-500 animate-pulse',
  uploaded: 'bg-sky-500',
  new: 'bg-amber-500',
  processing: 'bg-amber-500 animate-pulse',
  reviewed: 'bg-[#cdf950]',
  catalog: 'bg-indigo-500',
  catalog_pending: 'bg-indigo-400',
  catalog_ready: 'bg-[#cdf950]',
  catalog_syncing: 'bg-indigo-500 animate-pulse',
  draft: 'bg-violet-500',
  available: 'bg-emerald-500',
  reserved: 'bg-amber-500',
  sold: 'bg-rose-500',
  archived: 'bg-muted-foreground/50',
  issue: 'bg-red-500',
}

function relativeTime(ms: number): string {
  if (!ms) return ''
  const diff = Math.max(0, Date.now() - ms)
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

export default function SharedPipelineCard({ refreshSignal }: { refreshSignal: number }) {
  const [counts, setCounts] = useState<Counts | null>(null)
  const [items, setItems] = useState<RecentItem[]>([])
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/pipeline', { cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as { counts?: Counts; recent?: RecentItem[] }
      if (data.counts) setCounts(data.counts)
      if (data.recent) setItems(data.recent.slice(0, 6))
      setLoaded(true)
    } catch {
      // Non-blocking shared status view
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 300)
    return () => window.clearTimeout(timer)
  }, [load, refreshSignal])

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, 20000)
    return () => window.clearInterval(interval)
  }, [load])

  return (
    <section
      aria-label="All devices pipeline status"
      className="rounded-2xl bg-card border border-border p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">All devices status</h2>
          <p className="text-xs text-muted-foreground">Live across phones &amp; laptop</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Refresh all devices status"
            className="w-8 h-8 rounded-lg border border-border grid place-items-center text-muted-foreground hover:text-foreground hover:bg-secondary disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </button>
          <Link
            href="/admin/tracking"
            className="inline-flex items-center gap-1 text-xs font-semibold hover:underline underline-offset-2"
          >
            <span>Full view</span>
            <ArrowRight size={13} />
          </Link>
        </div>
      </div>

      {counts && (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center">
          {[
            ['Uploading', counts.uploading],
            ['Gemini', counts.gemini],
            ['Sheet', counts.sheet],
            ['Draft', counts.draft],
            ['Live', counts.live],
            ['Error', counts.issue],
          ].map(([label, value]) => (
            <div
              key={label}
              className={`rounded-lg border px-2 py-2 ${
                label === 'Error' && Number(value) > 0
                  ? 'border-rose-500/40 bg-rose-500/10'
                  : 'border-border bg-secondary/40'
              }`}
            >
              <div className="text-base font-semibold tabular-nums leading-tight">{value}</div>
              <div className="text-[10.5px] text-muted-foreground mt-0.5 truncate">{label}</div>
            </div>
          ))}
        </div>
      )}

      {!loaded ? (
        <p className="text-xs text-muted-foreground py-2">Checking shared pipeline status…</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-muted-foreground py-2">
          No shared uploads found yet. New uploads appear here on every device.
        </p>
      ) : (
        <div className="divide-y divide-border">
          {items.map((item) => (
            <Link
              key={item.code}
              href={item.productId ? `/admin/products/${item.productId}/edit` : '/admin/tracking'}
              className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0 hover:bg-secondary/30 -mx-1 px-1 rounded-lg transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full shrink-0 ${DOT_COLOR[item.stage] || 'bg-muted-foreground'}`}
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium truncate">{item.title || item.code}</p>
                  <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 truncate">
                    <span>{item.label}</span>
                    {item.sourceDevice && (
                      <span className="inline-flex items-center gap-0.5">
                        · <Smartphone size={10} /> {item.sourceDevice}
                      </span>
                    )}
                    {item.updatedAt > 0 && <span>· {relativeTime(item.updatedAt)}</span>}
                  </p>
                </div>
              </div>
              {(item.issue || item.stuckHint) && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300 shrink-0">
                  Check
                </span>
              )}
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}
