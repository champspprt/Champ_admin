'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Bell, CheckCheck, RefreshCw, X } from 'lucide-react'

type StageKey =
  | 'queued'
  | 'uploading'
  | 'uploaded'
  | 'new'
  | 'processing'
  | 'reviewed'
  | 'catalog'
  | 'catalog_pending'
  | 'catalog_ready'
  | 'catalog_syncing'
  | 'draft'
  | 'available'
  | 'reserved'
  | 'sold'
  | 'archived'
  | 'issue'

interface NotificationItem {
  code: string
  title: string
  stage: StageKey
  label: string
  issue: string
  sourceDevice?: string
  productId: string
  created: number
}

const STORAGE_KEY = 'acs_process_seen_stages_v1'
const ACTIONABLE_STAGES = new Set<StageKey>([
  'reviewed',
  'catalog',
  'catalog_pending',
  'catalog_ready',
  'draft',
  'issue',
])

const STAGE_DOT: Record<StageKey, string> = {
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

function readSeen(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Record<string, string>) : {}
  } catch {
    return {}
  }
}

function writeSeen(map: Record<string, string>) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function persistSeenRemote(map: Record<string, string>) {
  void fetch('/api/admin/notifications', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seen: map }),
  }).catch(() => {})
}

function getHref(item: NotificationItem): string {
  if (item.productId) return `/admin/products/${item.productId}/edit`
  if (
    item.stage === 'catalog' ||
    item.stage === 'catalog_pending' ||
    item.stage === 'catalog_ready' ||
    item.stage === 'catalog_syncing'
  ) {
    return '/admin/catalog'
  }
  return '/admin/tracking'
}

export default function ProcessNotifications() {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [items, setItems] = useState<NotificationItem[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [seen, setSeen] = useState<Record<string, string>>({})
  const [loadedOnce, setLoadedOnce] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/notifications', { cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as {
        items?: NotificationItem[]
        seen?: Record<string, string> | null
        warnings?: string[]
      }
      setItems(data.items ?? [])
      setWarnings(data.warnings ?? [])
      if (data.seen && typeof data.seen === 'object') {
        const merged = { ...readSeen(), ...data.seen }
        setSeen(merged)
        writeSeen(merged)
      }
      setLoadedOnce(true)
    } catch {
      // Silent fail — never disrupt admin workflows
    } finally {
      setLoading(false)
    }
  }, [])

  // Load seen map & silently fetch once on mount (non-blocking)
  useEffect(() => {
    setSeen(readSeen())
    const timer = window.setTimeout(() => {
      void load()
    }, 600)
    return () => window.clearTimeout(timer)
  }, [load])

  // Refresh silently whenever popover opens
  useEffect(() => {
    if (open) void load()
  }, [open, load])

  // Close on click outside or Escape
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const unreadCodes = useMemo(() => {
    const set = new Set<string>()
    for (const item of items) {
      const lastStage = seen[item.code]
      if (!lastStage) {
        if (ACTIONABLE_STAGES.has(item.stage)) set.add(item.code)
      } else if (lastStage !== item.stage) {
        set.add(item.code)
      }
    }
    return set
  }, [items, seen])

  const unreadCount = unreadCodes.size

  const markAllRead = () => {
    const next: Record<string, string> = { ...seen }
    for (const item of items) {
      next[item.code] = item.stage
    }
    setSeen(next)
    writeSeen(next)
    persistSeenRemote(next)
  }

  const markOneRead = (item: NotificationItem) => {
    const next = { ...seen, [item.code]: item.stage }
    setSeen(next)
    writeSeen(next)
    persistSeenRemote(next)
    setOpen(false)
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={unreadCount > 0 ? `Process notifications (${unreadCount} new)` : 'Process notifications'}
        aria-expanded={open}
        title="Process updates"
        className="relative w-9 h-9 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary grid place-items-center transition-colors"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#cdf950] text-[#0f120e] text-[10px] font-bold grid place-items-center leading-none">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Process notifications"
          className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-[62px] sm:top-11 sm:w-[360px] max-h-[75dvh] rounded-2xl border border-border bg-card shadow-xl z-50 flex flex-col overflow-hidden acs-view-enter"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border">
            <div className="flex items-center gap-2 min-w-0">
              <strong className="text-[13.5px] font-semibold">Process updates</strong>
              {unreadCount > 0 && (
                <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-secondary text-foreground tabular-nums">
                  {unreadCount} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void load()}
                disabled={loading}
                aria-label="Refresh notifications"
                className="w-7 h-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary grid place-items-center disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                className="w-7 h-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary grid place-items-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {warnings.length > 0 && (
            <div className="px-4 py-2 bg-amber-500/10 border-b border-border text-[11.5px] text-amber-700 dark:text-amber-300">
              {warnings[0]}
            </div>
          )}

          <div className="flex-1 overflow-y-auto divide-y divide-border">
            {!loadedOnce && loading ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                Checking pipeline status…
              </div>
            ) : items.length === 0 ? (
              <div className="p-8 text-center space-y-1">
                <p className="text-[13px] font-medium">No updates yet</p>
                <p className="text-xs text-muted-foreground">
                  Upload a product to track Gemini, Draft &amp; Live steps here.
                </p>
              </div>
            ) : (
              items.map((item) => {
                const isNew = unreadCodes.has(item.code)
                return (
                  <Link
                    key={item.code}
                    href={getHref(item)}
                    onClick={() => markOneRead(item)}
                    className={`flex items-start gap-3 px-4 py-3 hover:bg-secondary/50 transition-colors ${
                      isNew ? 'bg-secondary/25' : ''
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${STAGE_DOT[item.stage]}`}
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium truncate">
                          {item.title || item.code}
                        </span>
                        {isNew && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#cdf950] text-[#0f120e] shrink-0">
                            New
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-muted-foreground truncate">
                        {item.label}
                        {item.sourceDevice ? ` · ${item.sourceDevice}` : ''}
                        {item.title ? ` · ${item.code}` : ''}
                      </p>
                      {item.issue && (
                        <p className="text-[11.5px] text-red-500 leading-snug">{item.issue}</p>
                      )}
                    </div>
                  </Link>
                )
              })
            )}
          </div>

          <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-t border-border bg-secondary/25 text-xs">
            <button
              type="button"
              onClick={markAllRead}
              disabled={unreadCount === 0}
              className="inline-flex items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground disabled:opacity-40"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
            <Link
              href="/admin/tracking"
              onClick={() => setOpen(false)}
              className="font-semibold hover:underline underline-offset-2"
            >
              Full tracking →
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
