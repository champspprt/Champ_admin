'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Search,
  Trash2,
  Edit,
  ExternalLink,
  X,
  LayoutGrid,
  List,
  Check,
} from 'lucide-react'
import { toast } from 'sonner'
import Image from '@/components/CatalogImage'
import { storefront } from '@/lib/storefront'
import type { ProductStatus, Product, Category, Brand } from '@/types'

interface InventoryListProps {
  initialProducts: Product[]
  categories: Category[]
  brands: Brand[]
}

type StatusFilter = 'all' | 'draft' | 'available' | 'reserved' | 'sold' | 'archived'
const STATUS_OPTIONS: ProductStatus[] = ['available', 'reserved', 'sold', 'draft', 'archived']
const FILTER_OPTIONS: StatusFilter[] = ['all', 'available', 'reserved', 'sold', 'draft', 'archived']

export default function InventoryList({
  initialProducts,
}: InventoryListProps) {
  const [products, setProducts] = useState<Product[]>(initialProducts)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [bulkWorking, setBulkWorking] = useState(false)
  const router = useRouter()

  const currencySymbol = process.env.NEXT_PUBLIC_CURRENCY_SYMBOL || '₹'

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: products.length,
      draft: 0,
      available: 0,
      reserved: 0,
      sold: 0,
      archived: 0,
    }
    for (const p of products) {
      counts[p.status] = (counts[p.status] || 0) + 1
    }
    return counts
  }, [products])

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return products.filter((product) => {
      const matchesStatus = statusFilter === 'all' || product.status === statusFilter
      if (!matchesStatus) return false
      if (!q) return true
      return (
        product.title.toLowerCase().includes(q) ||
        product.slug.toLowerCase().includes(q) ||
        Boolean(product.brand?.name?.toLowerCase().includes(q)) ||
        Boolean(product.category?.name?.toLowerCase().includes(q)) ||
        Boolean(product.size?.toLowerCase().includes(q))
      )
    })
  }, [products, search, statusFilter])

  const handleToggleSelectAll = () => {
    if (selectedIds.length === filteredProducts.length) {
      setSelectedIds([])
    } else {
      setSelectedIds(filteredProducts.map((p) => p.id))
    }
  }

  const handleToggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    )
  }

  const handleStatusChange = async (product: Product, nextStatus: ProductStatus) => {
    if (product.status === nextStatus) return
    const prevStatus = product.status

    setProducts((curr) =>
      curr.map((p) => (p.id === product.id ? { ...p, status: nextStatus } : p))
    )

    try {
      const response = await fetch(`/api/admin/products/${product.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      })
      if (!response.ok) throw new Error()
      toast.success(`${product.title} → ${nextStatus}`)
    } catch {
      setProducts((curr) =>
        curr.map((p) => (p.id === product.id ? { ...p, status: prevStatus } : p))
      )
      toast.error('Could not update status')
    }
  }

  const handleBulkStatusChange = async (newStatus: ProductStatus) => {
    if (selectedIds.length === 0) return
    const ids = [...selectedIds]
    const prevSnapshot = products

    setBulkWorking(true)
    setProducts((curr) =>
      curr.map((p) => (ids.includes(p.id) ? { ...p, status: newStatus } : p))
    )
    setSelectedIds([])

    try {
      const res = await fetch('/api/admin/products/bulk', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, status: newStatus }),
      })
      if (!res.ok) {
        const errData = await res.json()
        throw new Error(errData.error || 'Failed to update selected items')
      }
      toast.success(`Updated ${ids.length} → ${newStatus}`)
    } catch (err) {
      setProducts(prevSnapshot)
      toast.error(err instanceof Error ? err.message : 'Failed to update items')
    } finally {
      setBulkWorking(false)
    }
  }

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return
    if (!confirm(`Delete ${selectedIds.length} selected drops?`)) return

    const ids = [...selectedIds]
    setBulkWorking(true)
    try {
      const res = await fetch('/api/admin/products/bulk', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      })
      if (!res.ok) {
        const errData = await res.json()
        throw new Error(errData.error || 'Failed to delete selected items')
      }
      setProducts((prev) => prev.filter((p) => !ids.includes(p.id)))
      setSelectedIds([])
      toast.success(`Deleted ${ids.length} drops`)
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete items')
    } finally {
      setBulkWorking(false)
    }
  }

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`Delete "${title}"?`)) return

    setDeletingId(id)
    try {
      const res = await fetch(`/api/admin/products/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const errData = await res.json()
        throw new Error(errData.error || 'Failed to delete product')
      }
      setProducts((prev) => prev.filter((p) => p.id !== id))
      setSelectedIds((prev) => prev.filter((i) => i !== id))
      toast.success(`Deleted "${title}"`)
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete product')
    } finally {
      setDeletingId(null)
    }
  }

  const getPrimaryImage = (product: Product) =>
    product.images?.find((i) => i.is_primary)?.url || product.images?.[0]?.url || null

  return (
    <div className="space-y-5 acs-view-enter">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h1 className="font-display text-[26px] sm:text-[32px] font-semibold leading-tight">
              Products
            </h1>
            <span className="text-[13.5px] text-muted-foreground font-mono-num">
              {filteredProducts.length}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setViewMode((v) => (v === 'grid' ? 'table' : 'grid'))}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-border bg-card hover:bg-secondary text-[13px] font-medium transition-colors"
          >
            {viewMode === 'grid' ? (
              <>
                <List className="w-4 h-4" />
                <span>Table</span>
              </>
            ) : (
              <>
                <LayoutGrid className="w-4 h-4" />
                <span>Grid</span>
              </>
            )}
          </button>
        </div>
        <p className="text-[13.5px] text-muted-foreground">
          Tap any item to edit details, photos, or pricing.
        </p>
      </div>

      {/* Search + Status Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative w-full lg:max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            name="product-search"
            aria-label="Search drops"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search..."
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-border bg-card text-[13px] placeholder:text-muted-foreground outline-none focus:border-foreground/35 transition-colors"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {FILTER_OPTIONS.map((status) => {
            const active = statusFilter === status
            return (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium capitalize whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
                }`}
              >
                <span>{status}</span>
                <span className="font-mono-num text-[10.5px] opacity-65">
                  {statusCounts[status]}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Lookbook Grid or Minimal Table */}
      {filteredProducts.length === 0 ? (
        <div className="rounded-xl bg-card border border-border py-14 px-4 text-center space-y-3">
          <p className="text-[14px] font-medium">No matching drops</p>
          <p className="text-[13px] text-muted-foreground">Try a different search or filter.</p>
          {(search || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearch('')
                setStatusFilter('all')
              }}
              className="inline-flex items-center h-9 px-4 rounded-lg border border-border bg-card hover:bg-secondary text-[13px] font-medium transition-colors"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-5">
          {filteredProducts.map((product) => {
            const img = getPrimaryImage(product)
            const isSelected = selectedIds.includes(product.id)
            return (
              <article key={product.id} className="group min-w-0 flex flex-col gap-2">
                <div
                  className={`relative aspect-[4/3] rounded-xl bg-secondary overflow-hidden border transition-colors ${
                    isSelected ? 'border-[#cdf950]' : 'border-border'
                  }`}
                >
                  <Link
                    href={`/admin/products/${product.id}/edit`}
                    className="block w-full h-full"
                    aria-label={`Edit ${product.title}`}
                  >
                    {img ? (
                      <Image
                        src={img}
                        alt={product.title}
                        fill
                        sizes="(max-width: 768px) 45vw, 260px"
                        className="object-cover transition-opacity duration-200 group-hover:opacity-90"
                      />
                    ) : (
                      <div className="w-full h-full grid place-items-center text-[11px] font-medium text-muted-foreground">
                        No photo
                      </div>
                    )}
                  </Link>

                  {/* Hidden until hover or selected for ultra-clean lookbook photos */}
                  <button
                    type="button"
                    onClick={() => handleToggleSelectOne(product.id)}
                    aria-label={`Select ${product.title}`}
                    className={`absolute top-2 left-2 w-6 h-6 rounded-md border grid place-items-center transition-opacity ${
                      isSelected
                        ? 'opacity-100 bg-[#cdf950] border-[#cdf950] text-[#0f120e]'
                        : 'opacity-0 group-hover:opacity-100 focus:opacity-100 bg-black/50 border-white/30 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                  </button>

                  {product.size && (
                    <span className="pointer-events-none absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px] font-medium opacity-0 group-hover:opacity-100 transition-opacity">
                      {product.size}
                    </span>
                  )}
                </div>

                <Link
                  href={`/admin/products/${product.id}/edit`}
                  className="text-[13px] font-medium truncate hover:underline leading-snug"
                  title={product.title}
                >
                  {product.title}
                </Link>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                  <span className="text-[13px] text-muted-foreground font-mono-num">
                    {currencySymbol}
                    {Number(product.price).toLocaleString('en-IN')}
                  </span>

                  <select
                    id={`grid-status-${product.id}`}
                    name={`status-${product.id}`}
                    aria-label={`Status for ${product.title}`}
                    value={product.status}
                    onChange={(e) => handleStatusChange(product, e.target.value as ProductStatus)}
                    className="acs-select w-full sm:w-auto"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="rounded-xl bg-card border border-border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-border text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  <th className="py-3 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      aria-label="Select all drops"
                      checked={
                        selectedIds.length === filteredProducts.length &&
                        filteredProducts.length > 0
                      }
                      onChange={handleToggleSelectAll}
                      className="accent-foreground h-3.5 w-3.5 cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-3">Drop</th>
                  <th className="py-3 px-3">Size</th>
                  <th className="py-3 px-3">Price</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-[13px]">
                {filteredProducts.map((product) => {
                  const img = getPrimaryImage(product)
                  const isSelected = selectedIds.includes(product.id)
                  return (
                    <tr
                      key={product.id}
                      className={`hover:bg-secondary/40 transition-colors ${isSelected ? 'bg-secondary/60' : ''}`}
                    >
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          aria-label={`Select ${product.title}`}
                          checked={isSelected}
                          onChange={() => handleToggleSelectOne(product.id)}
                          className="accent-foreground h-3.5 w-3.5 cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative h-9 w-9 rounded-md bg-secondary border border-border overflow-hidden shrink-0">
                            {img ? (
                              <Image src={img} alt={product.title} fill sizes="36px" className="object-cover" />
                            ) : (
                              <div className="w-full h-full grid place-items-center text-[8px] text-muted-foreground">
                                ACS
                              </div>
                            )}
                          </div>
                          <span className="font-medium truncate max-w-[260px]">{product.title}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-muted-foreground text-[12px]">
                        {product.size || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num">
                        {currencySymbol}
                        {Number(product.price).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          id={`tbl-status-${product.id}`}
                          name={`status-${product.id}`}
                          aria-label={`Status for ${product.title}`}
                          value={product.status}
                          onChange={(e) => handleStatusChange(product, e.target.value as ProductStatus)}
                          className="acs-select"
                        >
                          {STATUS_OPTIONS.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          {product.status !== 'draft' && product.status !== 'archived' && (
                            <Link
                              href={`${storefront}/shop/${product.slug}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-7 h-7 rounded-md grid place-items-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                              title="View on storefront"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </Link>
                          )}
                          <Link
                            href={`/admin/products/${product.id}/edit`}
                            className="w-7 h-7 rounded-md grid place-items-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                            title="Edit drop"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleDelete(product.id, product.title)}
                            disabled={deletingId === product.id}
                            className="w-7 h-7 rounded-md grid place-items-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-50"
                            title="Delete drop"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Minimal Floating Bulk Action Bar */}
      <div
        role="region"
        aria-label="Bulk actions"
        className={`fixed left-1/2 -translate-x-1/2 z-50 flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-foreground text-background shadow-lg max-w-[calc(100vw-24px)] overflow-x-auto transition-all duration-200 ease-[var(--ease-out)] ${
          selectedIds.length > 0
            ? 'bottom-[max(76px,calc(env(safe-area-inset-bottom)+68px))] lg:bottom-5 opacity-100 translate-y-0 pointer-events-auto'
            : 'bottom-0 opacity-0 translate-y-20 pointer-events-none'
        }`}
      >
        <span className="shrink-0 px-2 py-0.5 rounded-md bg-[#cdf950] text-[#0f120e] text-[11.5px] font-semibold">
          {selectedIds.length}
        </span>
        <button
          type="button"
          disabled={bulkWorking}
          onClick={() => handleBulkStatusChange('available')}
          className="shrink-0 h-7 px-2.5 rounded-md hover:bg-background/15 text-[12px] font-medium transition-colors"
        >
          Available
        </button>
        <button
          type="button"
          disabled={bulkWorking}
          onClick={() => handleBulkStatusChange('reserved')}
          className="shrink-0 h-7 px-2.5 rounded-md hover:bg-background/15 text-[12px] font-medium transition-colors"
        >
          Reserved
        </button>
        <button
          type="button"
          disabled={bulkWorking}
          onClick={() => handleBulkStatusChange('sold')}
          className="shrink-0 h-7 px-2.5 rounded-md hover:bg-background/15 text-[12px] font-medium transition-colors"
        >
          Sold
        </button>
        <button
          type="button"
          disabled={bulkWorking}
          onClick={handleBulkDelete}
          className="shrink-0 h-7 px-2.5 rounded-md hover:bg-red-500/80 text-[12px] font-medium transition-colors"
        >
          Delete
        </button>
        <button
          type="button"
          onClick={() => setSelectedIds([])}
          aria-label="Clear selection"
          className="shrink-0 w-7 h-7 rounded-md hover:bg-background/15 grid place-items-center"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  )
}
