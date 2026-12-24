'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Clock,
  RefreshCw,
  Search,
  Smartphone,
} from 'lucide-react'
import { openQueue, queued, type QueueItem } from '@/lib/quick-upload/queue'
import { stages, track, type Snapshot, type StageKey } from '@/lib/quick-upload/tracking'
import { storefront } from '@/lib/storefront'

const filters = [
  ['All', 'all'],
  ['Uploading', 'queued uploading'],
  ['Gemini', 'uploaded new processing'],
  ['In Sheet', 'reviewed catalog catalog_pending catalog_ready catalog_syncing'],
  ['Draft', 'draft'],
  ['Live / Sold', 'available reserved sold'],
  ['Attention', 'issue'],
] as const

const STEPS = ['Upload', 'Gemini', 'Sheet', 'Draft', 'Live'] as const
const action =
  'inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-secondary transition-colors'
const pageSize = 30

function stepIndexFor(stage: StageKey): number {
  switch (stage) {
    case 'queued':
    case 'uploading':
      return 0
    case 'uploaded':
    case 'new':
    case 'processing':
      return 1
    case 'reviewed':
    case 'catalog':
    case 'catalog_pending':
    case 'catalog_ready':
    case 'catalog_syncing':
      return 2
    case 'draft':
      return 3
    case 'available':
    case 'reserved':
    case 'sold':
    case 'archived':
      return 4
    default:
      return -1
  }
}

function relativeTime(ms: number, now: number): string {
  if (!ms) return ''
  const diff = Math.max(0, now - ms)
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  return `${days}d ago`
}

function badgeClass(stage: StageKey, hasIssue: boolean): string {
  if (hasIssue || stage === 'issue') {
    return 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
  }
  if (stage === 'available' || stage === 'reserved' || stage === 'sold') {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
  }
  if (stage === 'catalog_ready' || stage === 'reviewed') {
    return 'bg-[#cdf950]/25 text-foreground'
  }
  if (stage === 'processing' || stage === 'uploading' || stage === 'catalog_syncing') {
    return 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
  }
  if (stage === 'draft') {
    return 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
  }
  return 'bg-secondary text-foreground'
}

export default function Tracker({
  owner,
  snapshot: initialSnapshot,
}: {
  owner: string
  snapshot: Snapshot
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>(initialSnapshot)
  const [refreshing, setRefreshing] = useState(false)
  const [jobs, setJobs] = useState<QueueItem[]>([])
  const [localError, setLocalError] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [limit, setLimit] = useState(pageSize)
  const [now, setNow] = useState(() => initialSnapshot.checkedAt ?? Date.now())

  const loadLocal = useCallback(async () => {
    try {
      const db = await openQueue(owner)
      try {
        const rows = await queued(db)
        setJobs(rows)
        setLocalError(false)
      } finally {
        db.close()
      }
    } catch {
      setLocalError(true)
    }
  }, [owner])

  const refreshAll = useCallback(async () => {
    setRefreshing(true)
    try {
      await loadLocal()
      const res = await fetch('/api/admin/pipeline', { cache: 'no-store' })
      if (res.ok) {
        const data = (await res.json()) as { snapshot?: Snapshot; checkedAt?: number }
        if (data.snapshot) setSnapshot(data.snapshot)
        setNow(data.checkedAt ?? Date.now())
      }
    } catch {
      // Keep last known snapshot on transient network errors
    } finally {
      setRefreshing(false)
    }
  }, [loadLocal])

  useEffect(() => {
    void loadLocal()
    const onFocus = () => {
      void loadLocal()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [loadLocal])

  // Auto-refresh every 20s while visible so Phone A, Phone B & Laptop stay in sync.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshAll()
      }
    }, 20000)
    return () => window.clearInterval(timer)
  }, [refreshAll])

  const rows = useMemo(() => track(snapshot, jobs), [snapshot, jobs])
  const match = (key: string, stage: string) => key === 'all' || key.split(' ').includes(stage)
  const visible = rows.filter(
    (row) =>
      match(filter, row.stage) &&
      [row.code, row.product?.title, row.catalog?.title, row.pipeline?.title, row.sourceDevice]
        .some((value) => value?.toLowerCase().includes(query.trim().toLowerCase())),
  )

  const warnings = localError
    ? [...snapshot.warnings, 'Cannot read this browser’s upload history.']
    : snapshot.warnings

  const lastCheckedText = snapshot.checkedAt
    ? relativeTime(snapshot.checkedAt, now)
    : 'just now'

  return (
    <div className="space-y-5 acs-view-enter">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h1 className="font-display text-[26px] sm:text-[32px] font-semibold tracking-tight">
            Pipeline tracking
          </h1>
          <p className="text-sm text-muted-foreground flex items-center gap-2 mt-0.5">
            <span>All devices · Upload → Gemini → Sheet → Draft → Live</span>
            <span className="hidden sm:inline text-xs">· Checked {lastCheckedText}</span>
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            className={action}
            disabled={refreshing}
            onClick={() => void refreshAll()}
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            {refreshing ? 'Syncing…' : 'Refresh'}
          </button>
          <Link href="/admin/quick-upload" className="lime-btn !min-h-9 !text-xs !px-3.5">
            Quick upload
          </Link>
        </div>
      </div>

      {warnings.length > 0 && (
        <div
          role="status"
          className="space-y-1 text-xs leading-5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3"
        >
          <strong>Partial status</strong>
          {warnings.map((message) => (
            <p key={message}>{message}</p>
          ))}
        </div>
      )}

      {snapshot.tableReady === false && (
        <div
          role="status"
          className="text-xs leading-5 rounded-xl border border-border bg-secondary/40 p-3 text-muted-foreground"
        >
          <strong className="text-foreground">Cross-device upload ledger not enabled yet:</strong>{' '}
          run <code>automation/pipeline-schema.sql</code> once in Supabase SQL Editor to see live{' '}
          <em>Uploading</em> items and device names across phones and laptop.
        </div>
      )}

      {/* Stage Funnel Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2" aria-label="Filter by stage">
        {filters.map(([label, key]) => {
          const count = rows.filter((r) => match(key, r.stage)).length
          return (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => {
                setFilter(key)
                setLimit(pageSize)
              }}
              className={`rounded-xl px-3 py-3 border text-left transition-colors ${
                filter === key
                  ? 'bg-foreground text-background border-foreground'
                  : 'bg-card border-border hover:border-foreground/50'
              }`}
            >
              <span className="block text-xs truncate">{label}</span>
              <span className="block text-2xl font-semibold tabular-nums mt-1">{count}</span>
            </button>
          )
        })}
      </div>

      {/* Search & Stage Select */}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center min-w-0 gap-2 rounded-lg border border-border bg-card px-3 h-10 flex-1">
          <Search size={15} className="shrink-0 text-muted-foreground" />
          <input
            type="search"
            aria-label="Search tracked products"
            placeholder="Search Product ID, name, or device…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(pageSize)
            }}
            className="w-full bg-transparent text-sm outline-none"
          />
        </label>
        <select
          aria-label="Product stage"
          value={filter}
          className="acs-select max-w-full"
          onChange={(e) => {
            setFilter(e.target.value)
            setLimit(pageSize)
          }}
        >
          <option value="all">All stages</option>
          {filters
            .filter(([, key]) => key.includes(' '))
            .map(([label, key]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          {Object.entries(stages).map(([key, title]) => (
            <option key={key} value={key}>
              {title}
            </option>
          ))}
        </select>
      </div>

      <p className="text-xs text-muted-foreground" aria-live="polite">
        {visible.length} {visible.length === 1 ? 'item' : 'items'} · Auto-refreshes every 20s while open
      </p>

      {/* Product Cards with 5-Step Visual Pipeline Stepper */}
      <div className="divide-y divide-border rounded-xl border border-border bg-card">
        {!visible.length && (
          <p className="p-6 text-sm text-muted-foreground">
            {rows.length
              ? 'No products match these filters.'
              : 'No uploads or imported products found yet.'}
          </p>
        )}

        {visible.slice(0, limit).map((row) => {
          const { product, upload, local, catalog, pipeline } = row
          const title = product?.title || catalog?.title || pipeline?.title || ''
          const count =
            upload?.photos ??
            pipeline?.photo_count ??
            (local?.saved ? 1 + local.saved.extras.length : local?.photos.length)
          const voice =
            upload?.voice ?? Boolean(pipeline?.has_voice || local?.voice || local?.saved?.audio)
          const published = product && ['available', 'reserved', 'sold'].includes(product.status)
          const activeStep = stepIndexFor(row.stage)
          const folderLink = local?.saved?.folder || row.folderUrl
          const updatedLabel = relativeTime(row.updatedAt || row.created, now)

          return (
            <article key={row.code} className="p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-60 space-y-1.5">
                  <div className="flex flex-wrap gap-2 items-center">
                    <h2 className="font-medium text-sm break-all">{title || row.code}</h2>
                    <span
                      className={`text-[11px] font-semibold rounded-md px-2 py-0.5 ${badgeClass(
                        row.stage,
                        Boolean(row.issue),
                      )}`}
                    >
                      {stages[row.stage]}
                    </span>
                    {row.sourceDevice && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground bg-secondary px-2 py-0.5 rounded-md">
                        <Smartphone size={11} />
                        {row.sourceDevice}
                      </span>
                    )}
                  </div>

                  {title && (
                    <p className="text-xs font-mono break-all text-muted-foreground">{row.code}</p>
                  )}

                  <p className="text-xs text-muted-foreground leading-5">
                    {[
                      count !== undefined &&
                        count > 0 &&
                        `${count} ${count === 1 ? 'photo' : 'photos'}`,
                      voice && 'Voice',
                      upload ? `Uploads · ${upload.status}` : local?.saved && 'Drive confirmed',
                      catalog?.syncStatus
                        ? `Catalog · ${catalog.syncStatus.toUpperCase()}`
                        : catalog && 'Catalog row',
                      catalog?.retries ? `${catalog.retries} ${catalog.retries === 1 ? 'retry' : 'retries'}` : '',
                      updatedLabel && updatedLabel,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>

                  {row.issue && (
                    <p className="flex items-start gap-1.5 text-xs text-red-600 dark:text-red-400 break-words">
                      <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                      <span>{row.issue}</span>
                    </p>
                  )}

                  {!row.issue && row.stuckHint && (
                    <p className="flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                      <Clock size={13} className="shrink-0 mt-0.5" />
                      <span>{row.stuckHint}</span>
                    </p>
                  )}
                </div>

                <div className="flex gap-2 flex-wrap">
                  {folderLink && (
                    <a className={action} href={folderLink} target="_blank" rel="noreferrer">
                      Drive <ArrowUpRight size={13} />
                    </a>
                  )}
                  {upload && snapshot.sheet && (
                    <a
                      className={action}
                      href={`https://docs.google.com/spreadsheets/d/${snapshot.sheet}/edit`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Sheet <ArrowUpRight size={13} />
                    </a>
                  )}
                  {published && (
                    <a
                      className={action}
                      href={`${storefront}/shop/${product.slug}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Shop <ArrowUpRight size={13} />
                    </a>
                  )}
                  {product ? (
                    <Link className={action} href={`/admin/products/${product.id}/edit`}>
                      Edit product
                    </Link>
                  ) : catalog || row.stage === 'reviewed' || row.stage.startsWith('catalog') ? (
                    <Link className={action} href="/admin/catalog">
                      Catalog import
                    </Link>
                  ) : (
                    <Link className={action} href="/admin/quick-upload">
                      Quick upload
                    </Link>
                  )}
                </div>
              </div>

              {/* 5-step visual pipeline progress bar */}
              <ol
                aria-label="Pipeline stages"
                className="grid grid-cols-5 gap-1.5 pt-1 text-[10px] sm:text-[11px]"
              >
                {STEPS.map((label, idx) => {
                  const done = activeStep > idx || (activeStep === 4 && idx === 4)
                  const current = activeStep === idx && !done
                  const isError = row.stage === 'issue' && idx === 0
                  return (
                    <li key={label} className="space-y-1">
                      <div
                        className={`h-1.5 rounded-full transition-colors ${
                          isError
                            ? 'bg-rose-500'
                            : done
                              ? 'bg-emerald-500'
                              : current
                                ? 'bg-[#cdf950]'
                                : 'bg-secondary'
                        }`}
                      />
                      <span
                        className={`flex items-center gap-1 truncate ${
                          done || current
                            ? 'text-foreground font-medium'
                            : 'text-muted-foreground'
                        }`}
                      >
                        {done && <Check size={10} className="text-emerald-500 shrink-0" />}
                        <span className="truncate">{label}</span>
                      </span>
                    </li>
                  )
                })}
              </ol>
            </article>
          )
        })}
      </div>

      {visible.length > limit && (
        <button type="button" className={action} onClick={() => setLimit(limit + pageSize)}>
          Show more ({visible.length - limit} remaining)
        </button>
      )}
    </div>
  )
}
