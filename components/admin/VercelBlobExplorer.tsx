'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  Check,
  ExternalLink,
  FileArchive,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

interface BlobFile {
  pathname: string
  name: string
  size: number
  uploadedAt: string
  kind: 'catalog' | 'temp'
  previewUrl: string | null
  isOrphaned: boolean
  productId: string | null
  productTitle: string | null
  productStatus: string | null
}

type Filter = 'all' | 'linked' | 'unused' | 'temp'

function formatBytes(bytes: number) {
  if (!bytes || bytes <= 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

export default function VercelBlobExplorer() {
  const [files, setFiles] = useState<BlobFile[]>([])
  const [configured, setConfigured] = useState(true)
  const [loading, setLoading] = useState(true)
  const [deleting, setDeleting] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [lightbox, setLightbox] = useState<BlobFile | null>(null)

  const loadFiles = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/storage/blob', { cache: 'no-store' })
      if (!res.ok) throw new Error('Failed to load Vercel Blob files')
      const data = (await res.json()) as { configured: boolean; files?: BlobFile[] }
      setConfigured(data.configured)
      setFiles(data.files ?? [])
      setSelected(new Set())
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load Vercel Blob files')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadFiles()
  }, [loadFiles])

  useEffect(() => {
    if (!lightbox) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightbox])

  const counts = useMemo(
    () => ({
      all: files.length,
      linked: files.filter((f) => f.kind === 'catalog' && !f.isOrphaned).length,
      unused: files.filter((f) => f.kind === 'catalog' && f.isOrphaned).length,
      temp: files.filter((f) => f.kind === 'temp').length,
    }),
    [files],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return files.filter((f) => {
      if (filter === 'linked' && (f.kind !== 'catalog' || f.isOrphaned)) return false
      if (filter === 'unused' && (f.kind !== 'catalog' || !f.isOrphaned)) return false
      if (filter === 'temp' && f.kind !== 'temp') return false
      if (!q) return true
      return (
        f.name.toLowerCase().includes(q) ||
        Boolean(f.productTitle?.toLowerCase().includes(q))
      )
    })
  }, [files, filter, query])

  const toggleSelect = (file: BlobFile) => {
    if (!file.isOrphaned) return
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(file.pathname)) next.delete(file.pathname)
      else next.add(file.pathname)
      return next
    })
  }

  const selectAllUnused = () => {
    const unusedPaths = filtered.filter((f) => f.isOrphaned).map((f) => f.pathname)
    setSelected(new Set(unusedPaths))
  }

  const handleDelete = async (paths: string[]) => {
    if (!paths.length) return
    if (!confirm(`Delete ${paths.length} unused Vercel Blob file(s)? This cannot be undone.`)) {
      return
    }
    setDeleting(true)
    try {
      const res = await fetch('/api/admin/storage/blob', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths }),
      })
      const data = (await res.json()) as {
        deletedCount?: number
        deletedPaths?: string[]
        error?: string
      }
      if (!res.ok) throw new Error(data.error || 'Delete failed')
      const removed = new Set(data.deletedPaths ?? [])
      setFiles((prev) => prev.filter((f) => !removed.has(f.pathname)))
      setSelected(new Set())
      if (lightbox && removed.has(lightbox.pathname)) setLightbox(null)
      toast.success(`Deleted ${data.deletedCount ?? removed.size} file(s)`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed')
    } finally {
      setDeleting(false)
    }
  }

  if (!configured) {
    return (
      <div className="rounded-xl bg-card border border-border p-10 text-center text-sm text-muted-foreground">
        Set <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-secondary">BLOB_READ_WRITE_TOKEN</code> to browse Vercel Blob images.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(['all', 'linked', 'unused', 'temp'] as Filter[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium capitalize whitespace-nowrap shrink-0 transition-colors ${
                filter === key
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
              }`}
            >
              <span>{key}</span>
              <span className="font-mono-num text-[10.5px] opacity-65">{counts[key]}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              name="blob-search"
              aria-label="Search Vercel Blob files"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search product or file..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-border bg-card text-[12.5px] placeholder:text-muted-foreground outline-none focus:border-foreground/35"
            />
          </div>

          {counts.unused + counts.temp > 0 && (
            <button
              type="button"
              onClick={selectAllUnused}
              className="h-9 px-3 rounded-lg border border-border bg-card hover:bg-secondary text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors"
            >
              Select unused
            </button>
          )}

          <button
            type="button"
            onClick={() => void loadFiles()}
            disabled={loading}
            aria-label="Refresh Vercel Blob files"
            className="w-9 h-9 rounded-lg border border-border bg-card hover:bg-secondary grid place-items-center shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Selected Unused Delete Bar */}
      {selected.size > 0 && (
        <div className="rounded-xl border border-border bg-card px-4 py-2.5 flex items-center justify-between gap-3">
          <span className="text-[12.5px] font-medium tabular-nums">
            {selected.size} unused selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="h-8 px-3 rounded-lg text-[12px] font-medium text-muted-foreground hover:text-foreground hover:bg-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDelete(Array.from(selected))}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-red-600 text-white text-[12px] font-semibold hover:bg-red-500 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{deleting ? 'Deleting…' : 'Delete'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <div className="aspect-[4/3] rounded-xl bg-secondary/70 animate-pulse" />
              <div className="h-3.5 w-3/4 rounded bg-secondary/60 animate-pulse" />
              <div className="h-3 w-1/3 rounded bg-secondary/40 animate-pulse" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl bg-card border border-border py-14 text-center text-[13px] text-muted-foreground">
          No Vercel Blob files match this filter.
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {filtered.map((file) => {
            const isSelected = selected.has(file.pathname)
            return (
              <article key={file.pathname} className="group min-w-0 flex flex-col gap-2">
                <div
                  className={`relative aspect-[4/3] rounded-xl bg-secondary border overflow-hidden transition-colors ${
                    isSelected ? 'border-[#cdf950]' : 'border-border'
                  }`}
                >
                  {file.previewUrl ? (
                    <button
                      type="button"
                      onClick={() => setLightbox(file)}
                      className="block w-full h-full"
                      aria-label={`Preview ${file.productTitle || file.name}`}
                    >
                      {/* Authenticated private stream route */}
                      <img
                        src={file.previewUrl}
                        alt={file.productTitle || file.name}
                        loading="lazy"
                        className="w-full h-full object-cover transition-opacity duration-200 group-hover:opacity-90"
                      />
                    </button>
                  ) : (
                    <div className="w-full h-full grid place-items-center text-muted-foreground">
                      <FileArchive className="w-7 h-7" />
                    </div>
                  )}

                  {file.isOrphaned && (
                    <button
                      type="button"
                      onClick={() => toggleSelect(file)}
                      aria-label={`Select unused file ${file.name}`}
                      className={`absolute top-2 left-2 w-6 h-6 rounded-md border grid place-items-center transition-opacity ${
                        isSelected
                          ? 'opacity-100 bg-[#cdf950] border-[#cdf950] text-[#0f120e]'
                          : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 bg-black/55 border-white/30 text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                    </button>
                  )}

                  <span
                    className={`absolute bottom-2 right-2 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      file.isOrphaned
                        ? 'bg-amber-500 text-black'
                        : 'bg-black/65 text-white'
                    }`}
                  >
                    {file.kind === 'temp' ? 'Temp' : file.isOrphaned ? 'Unused' : file.productStatus || 'Linked'}
                  </span>
                </div>

                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium truncate">
                      {file.productTitle || file.name}
                    </p>
                    <p className="text-[11.5px] text-muted-foreground tabular-nums">
                      {formatBytes(file.size)}
                    </p>
                  </div>
                  {file.productId ? (
                    <Link
                      href={`/admin/products/${file.productId}/edit`}
                      aria-label={`Edit ${file.productTitle}`}
                      className="p-1 text-muted-foreground hover:text-foreground shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDelete([file.pathname])}
                      aria-label={`Delete unused ${file.name}`}
                      className="p-1 text-muted-foreground hover:text-red-500 shrink-0 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {/* Lightbox Preview */}
      {lightbox && lightbox.previewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 bg-black/88 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl bg-card border border-border rounded-2xl overflow-hidden shadow-2xl acs-view-enter"
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">
                  {lightbox.productTitle || lightbox.name}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {formatBytes(lightbox.size)} ·{' '}
                  {new Date(lightbox.uploadedAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {lightbox.productId && (
                  <Link
                    href={`/admin/products/${lightbox.productId}/edit`}
                    className="h-8 px-3 rounded-lg bg-[#cdf950] text-[#0f120e] text-xs font-semibold inline-flex items-center"
                  >
                    Open product
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  aria-label="Close preview"
                  className="w-8 h-8 rounded-lg hover:bg-secondary grid place-items-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="bg-black/95 flex items-center justify-center max-h-[72dvh] overflow-hidden">
              <img
                src={lightbox.previewUrl}
                alt={lightbox.productTitle || lightbox.name}
                className="max-h-[72dvh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
