'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState, useTransition } from 'react'
import { ArrowUpRight, RefreshCw, Search } from 'lucide-react'
import { openQueue, queued, type QueueItem } from '@/lib/quick-upload/queue'
import { stages, track, type Snapshot } from '@/lib/quick-upload/tracking'
import { storefront } from '@/lib/storefront'

const filters = [
  ['All', 'all'], ['On device', 'queued'], ['Gemini', 'new'], ['Catalog', 'reviewed catalog'],
  ['Drafts', 'draft'], ['Published', 'available reserved sold'], ['Attention', 'issue'],
] as const
const action = 'inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-secondary'
const pageSize = 30

export default function Tracker({ owner, snapshot }: { owner: string; snapshot: Snapshot }) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [jobs, setJobs] = useState<QueueItem[]>([])
  const [localError, setLocalError] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [limit, setLimit] = useState(pageSize)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let disposed = false
    async function read() {
      const db = await openQueue(owner)
      try {
        const rows = await queued(db)
        if (!disposed) {
          setJobs(rows)
          setLocalError(false)
        }
      } finally {
        db.close()
      }
    }
    const load = () => read().catch(() => { if (!disposed) setLocalError(true) })
    void load()
    window.addEventListener('focus', load)
    return () => {
      disposed = true
      window.removeEventListener('focus', load)
    }
  }, [owner, revision])

  const rows = useMemo(() => track(snapshot, jobs), [snapshot, jobs])
  const match = (key: string, stage: string) => key === 'all' || key.split(' ').includes(stage)
  const visible = rows.filter(row =>
    match(filter, row.stage) && [row.code, row.product?.title, row.catalog?.title]
      .some(value => value?.toLowerCase().includes(query.trim().toLowerCase())),
  )
  const warnings = localError ? [...snapshot.warnings, 'Cannot read this browser’s upload history.'] : snapshot.warnings

  return (
    <div className="space-y-5 acs-view-enter">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h1 className="font-display text-[26px] sm:text-[32px] font-semibold tracking-tight">Product tracking</h1>
          <p className="text-sm text-muted-foreground">Follow each Product ID from Quick upload to the shop.</p>
        </div>
        <div className="flex gap-2">
          <button className={action} disabled={refreshing} onClick={() => {
            setRevision(value => value + 1)
            startRefresh(() => router.refresh())
          }}>
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            {refreshing ? 'Checking…' : 'Refresh'}
          </button>
          <Link href="/admin/quick-upload" className="lime-btn !min-h-10 !text-xs !px-3">Quick upload</Link>
        </div>
      </div>

      {warnings.length > 0 && (
        <div role="status" className="space-y-1 text-xs leading-5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
          <strong>Partial results</strong>
          {warnings.map(message => <p key={message}>{message}</p>)}
        </div>
      )}

      <div className="grid grid-cols-3 sm:grid-cols-4 xl:grid-cols-7 gap-2" aria-label="Filter by stage">
        {filters.map(([label, key]) => (
          <button key={key} type="button" aria-pressed={filter === key}
            onClick={() => { setFilter(key); setLimit(pageSize) }}
            className={`rounded-xl px-3 py-3 border text-left transition-colors ${filter === key
              ? 'bg-foreground text-background border-foreground' : 'bg-card border-border hover:border-foreground/50'}`}>
            <span className="block text-xs">{label}</span>
            <span className="block text-2xl font-semibold tabular-nums mt-1">{rows.filter(r => match(key, r.stage)).length}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center min-w-0 gap-2 rounded-lg border border-border bg-card px-3 h-10 flex-1">
          <Search size={15} className="shrink-0" />
          <input type="search" aria-label="Search tracked products" placeholder="Product ID or name"
            value={query} onChange={e => { setQuery(e.target.value); setLimit(pageSize) }}
            className="w-full bg-transparent text-sm outline-none" />
        </label>
        <select aria-label="Product stage" value={filter} className="acs-select max-w-full"
          onChange={e => { setFilter(e.target.value); setLimit(pageSize) }}>
          <option value="all">All stages</option>
          {filters.filter(([, key]) => key.includes(' ')).map(([label, key]) =>
            <option key={key} value={key}>{label}</option>)}
          {Object.entries(stages).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {visible.length} results · Pending uploads are local to this browser. Keep Quick upload open to sync.
      </p>
      <div className="divide-y divide-border rounded-xl border border-border bg-card">
        {!visible.length && <p className="p-6 text-sm text-muted-foreground">
          {rows.length ? 'No products match these filters.' : 'No uploads or imported products found in the connected sources.'}
        </p>}
        {visible.slice(0, limit).map(row => {
          const { product, upload, local, catalog } = row
          const count = upload?.photos ?? (local?.saved ? 1 + local.saved.extras.length : local?.photos.length)
          const voice = upload?.voice ?? Boolean(local?.voice || local?.saved?.audio)
          const published = product && ['available', 'reserved', 'sold'].includes(product.status)
          return (
            <article key={row.code} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0 flex-1 basis-60 space-y-1.5">
                <div className="flex flex-wrap gap-2 items-center">
                  <h2 className="font-medium text-sm break-all">{product?.title || catalog?.title || row.code}</h2>
                  <span className={`text-xs font-medium rounded-md px-2 py-1 ${row.issue
                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300' : published
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-secondary'}`}>
                    {stages[row.stage]}
                  </span>
                </div>
                {(product?.title || catalog?.title) && <p className="text-xs font-mono break-all text-muted-foreground">{row.code}</p>}
                <p className="text-xs text-muted-foreground leading-5">
                  {[
                    count !== undefined && count + (count === 1 ? ' photo' : ' photos'),
                    voice && 'Voice',
                    upload ? 'Sheet · ' + upload.status : local?.saved && 'Drive & Sheets confirmed',
                    catalog && 'Catalog row',
                    row.issue && product && 'Store · ' + stages[product.status],
                  ].filter(Boolean).join('  /  ')}
                </p>
                {row.issue && <p className="text-xs text-red-600 dark:text-red-400 break-words">{row.issue}</p>}
              </div>
              <div className="flex gap-2 flex-wrap">
                {local?.saved && <a className={action} href={local.saved.folder} target="_blank" rel="noreferrer">Files <ArrowUpRight size={13} /></a>}
                {upload && snapshot.sheet && <a className={action} href={'https://docs.google.com/spreadsheets/d/' + snapshot.sheet + '/edit'} target="_blank" rel="noreferrer">Sheet <ArrowUpRight size={13} /></a>}
                {published && <a className={action} href={storefront + '/shop/' + product.slug} target="_blank" rel="noreferrer">Shop <ArrowUpRight size={13} /></a>}
                {product ? <Link className={action} href={'/admin/products/' + product.id + '/edit'}>Edit product</Link>
                  : catalog || row.stage === 'reviewed' ? <Link className={action} href="/admin/catalog">Catalog import</Link>
                  : <Link className={action} href="/admin/quick-upload">View uploads</Link>}
              </div>
            </article>
          )
        })}
      </div>
      {visible.length > limit && <button className={action} onClick={() => setLimit(limit + pageSize)}>Show more</button>}
    </div>
  )
}
