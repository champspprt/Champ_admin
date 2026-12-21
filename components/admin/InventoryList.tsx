'use client'

import { storefront } from '@/lib/storefront'

import { useState } from 'react'
import Link from 'next/link'
import Image from '@/components/CatalogImage'
import { Search, Plus, Trash2, Edit, ExternalLink, RefreshCw, X, CheckSquare, Square } from 'lucide-react'
import { type ProductStatus, type Product, type Category, type Brand } from '@/types'
import { toast } from 'sonner'
import { useRouter } from 'next/navigation'

interface InventoryListProps {
  initialProducts: Product[]
  categories: Category[]
  brands: Brand[]
}

type StatusFilter = 'all' | 'draft' | 'available' | 'reserved' | 'sold' | 'archived'

export default function InventoryList({
  initialProducts,
  categories,
  brands
}: InventoryListProps) {
  const [products, setProducts] = useState<Product[]>(initialProducts)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [bulkWorking, setBulkWorking] = useState(false)
  const router = useRouter()

  const currencySymbol = process.env.NEXT_PUBLIC_CURRENCY_SYMBOL || '₹'

  // Filter products based on search query and status filter
  const filteredProducts = products.filter((product) => {
    const matchesSearch =
      product.title.toLowerCase().includes(search.toLowerCase()) ||
      product.slug.toLowerCase().includes(search.toLowerCase()) ||
      (product.brand?.name && product.brand.name.toLowerCase().includes(search.toLowerCase())) ||
      (product.category?.name && product.category.name.toLowerCase().includes(search.toLowerCase()))

    const matchesStatus = statusFilter === 'all' || product.status === statusFilter

    return matchesSearch && matchesStatus
  })

  // Checkbox Selection Logic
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

  // Bulk Status Update API
  const handleBulkStatusChange = async (newStatus: string) => {
    if (selectedIds.length === 0) return
    setBulkWorking(true)
    try {
      const res = await fetch('/api/admin/products/bulk', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds, status: newStatus })
      })

      if (!res.ok) {
        const errData = await res.json()
        throw new Error(errData.error || 'Failed to update selected items')
      }

      toast.success(`Updated ${selectedIds.length} items to "${newStatus}"`)
      setProducts((prev) =>
        prev.map((p) => (selectedIds.includes(p.id) ? { ...p, status: newStatus as any } : p))
      )
      setSelectedIds([])
      router.refresh()
    } catch (err: any) {
      toast.error(err.message || 'Failed to update items')
    } finally {
      setBulkWorking(false)
    }
  }

  const statusControl = (product: Product) => (
    <select
      aria-label={`Status for ${product.title}`}
      disabled={bulkWorking}
      value={product.status}
      className="rounded-lg px-2 py-2 bg-secondary text-foreground text-xs capitalize border border-border"
      onChange={async event => {
        const status = event.target.value as ProductStatus
        setBulkWorking(true)
        try {
          const response = await fetch('/api/admin/products/' + product.id, {
            method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({status})
          })
          if (!response.ok) throw new Error()
          setProducts(current => current.map(p=>p.id===product.id ? {...p,status} : p))
          toast.success('Status updated')
          router.refresh()
        } catch {
          toast.error('Could not update status')
        } finally {
          setBulkWorking(false)
        }
      }}
    >
      {['available','reserved','sold','draft','archived'].map(s=><option key={s} value={s}>{s}</option>)}
    </select>
  )

  // Bulk Delete API
  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return
    if (!confirm(`Are you sure you want to delete ${selectedIds.length} selected items?`)) return

    setBulkWorking(true)
    try {
      const res = await fetch('/api/admin/products/bulk', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds })
      })

      if (!res.ok) {
        const errData = await res.json()
        throw new Error(errData.error || 'Failed to delete selected items')
      }

      toast.success(`Deleted ${selectedIds.length} items`)
      setProducts((prev) => prev.filter((p) => !selectedIds.includes(p.id)))
      setSelectedIds([])
      router.refresh()
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete items')
    } finally {
      setBulkWorking(false)
    }
  }

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`Are you sure you want to delete "${title}"?`)) return

    setDeletingId(id)
    try {
      const res = await fetch(`/api/admin/products/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const errData = await res.json()
        throw new Error(errData.error || 'Failed to delete product')
      }

      toast.success(`Deleted "${title}"`)
      setProducts((prev) => prev.filter((p) => p.id !== id))
      setSelectedIds((prev) => prev.filter((i) => i !== id))
      router.refresh()
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete product')
    } finally {
      setDeletingId(null)
    }
  }

  const statuses: StatusFilter[] = ['all', 'draft', 'available', 'reserved', 'sold', 'archived']

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border/25 pb-6">
        <div>
          <h1 className="text-3xl md:text-5xl font-bold tracking-tight">
            Inventory
          </h1>
          <p className="text-sm text-foreground/65 mt-2">
            Manage your curated 1-of-1 drops ({filteredProducts.length} items shown)
          </p>
        </div>
        <div className="w-full sm:w-auto">
          <Link
            href="/admin/products/new"
            className="inline-flex items-center justify-center gap-2 bg-foreground text-background text-sm font-bold px-5 py-3 hover:bg-foreground/80 transition-colors rounded-lg w-full sm:w-auto min-h-[44px]"
          >
            <Plus className="h-4 w-4" /> Add product
          </Link>
        </div>
      </div>

      {/* Filters and Search Row */}
      <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
        {/* Search */}
        <div className="relative w-full md:max-w-xs">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search catalog..."
            className="w-full bg-secondary/20 border border-border/25 px-3 py-2.5 pl-9 text-sm sm:text-xs text-foreground placeholder:text-foreground/35 outline-none focus:border-foreground/40 transition-all rounded-lg min-h-[42px] sm:min-h-[38px]"
          />
          <Search className="absolute left-3 top-3.5 sm:top-3 h-3.5 w-3.5 text-foreground/40" />
        </div>

        {/* Status Pills */}
        <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto pb-2 -mb-2 md:pb-0 md:mb-0 whitespace-nowrap [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] flex-nowrap">
          {statuses.map((status) => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={`px-3.5 py-2 sm:py-1.5 text-xs sm:text-[9px] font-black uppercase tracking-widest border rounded-lg transition-all cursor-pointer flex-shrink-0 inline-flex items-center justify-center min-h-[38px] sm:min-h-[32px] ${
                statusFilter === status
                  ? 'bg-foreground text-background border-foreground'
                  : 'border-border/15 text-foreground/60 hover:border-foreground/30 hover:text-foreground bg-secondary/10'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      <div className="border border-border rounded-lg overflow-hidden bg-secondary/5 shadow-[0_0_22px_rgba(255,255,255,0.04)]">
        {/* Desktop View */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border/20 bg-secondary/20 text-[9px] font-black uppercase tracking-widest text-foreground/50">
                <th className="py-4 px-3 w-10 text-center">
                  <input
                    type="checkbox"
                    checked={selectedIds.length === filteredProducts.length && filteredProducts.length > 0}
                    onChange={handleToggleSelectAll}
                    className="rounded-xs accent-foreground cursor-pointer h-3.5 w-3.5"
                    title="Select All Items"
                  />
                </th>
                <th className="py-4 px-4 w-16">Item</th>
                <th className="py-4 px-4">Title</th>
                <th className="py-4 px-4">Brand / Cat</th>
                <th className="py-4 px-4">Details</th>
                <th className="py-4 px-4">Price</th>
                <th className="py-4 px-4 text-center">Views</th>
                <th className="py-4 px-4">Status</th>
                <th className="py-4 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/10 text-xs">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-foreground/45 uppercase font-bold tracking-widest">
                    No products found matching criteria
                  </td>
                </tr>
              ) : (
                filteredProducts.map((product) => {
                  const primaryImg = product.images?.find((i) => i.is_primary)?.url || product.images?.[0]?.url || 'https://images.unsplash.com/photo-1523381210434-271e8be1f52b?auto=format&fit=crop&q=80&w=100'
                  const isSelected = selectedIds.includes(product.id)
                  return (
                    <tr
                      key={product.id}
                      className={`hover:bg-secondary/10 transition-colors ${isSelected ? 'bg-secondary/15' : ''}`}
                    >
                      <td className="py-4 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectOne(product.id)}
                          className="rounded-xs accent-foreground cursor-pointer h-3.5 w-3.5"
                        />
                      </td>
                      <td className="py-4 px-4">
                        <div className="relative h-12 w-9 overflow-hidden bg-secondary border border-border/10 rounded-lg">
                          <Image
                            src={primaryImg}
                            alt={product.title}
                            fill
                            sizes="36px"
                            className="object-cover"
                          />
                        </div>
                      </td>
                      <td className="py-4 px-4 max-w-[200px]">
                        <span className="font-bold uppercase tracking-wider block truncate">
                          {product.title}
                        </span>
                        <span className="text-[9px] text-foreground/40 font-semibold block truncate">
                          {product.slug}
                        </span>
                      </td>
                      <td className="py-4 px-4 space-y-0.5">
                        <span className="font-bold text-foreground/80 block uppercase tracking-wider text-[10px]">
                          {product.brand?.name || 'Generic'}
                        </span>
                        <span className="text-[9px] text-foreground/45 uppercase tracking-widest block font-bold">
                          {product.category?.name || 'Uncategorized'}
                        </span>
                      </td>
                      <td className="py-4 px-4 space-y-0.5">
                        <span className="block font-medium">Size: {product.size || 'One Size'}</span>
                        <span className="block text-[10px] text-foreground/50 uppercase font-semibold">
                          Cond: {product.condition} • {product.color || 'Curated'}
                        </span>
                      </td>
                      <td className="py-4 px-4 font-black">
                        {currencySymbol}{product.price.toLocaleString()}
                      </td>
                      <td className="py-4 px-4 text-center font-bold text-foreground/60">
                        {product.view_count}
                      </td>
                      <td className="py-4 px-4">
                        {statusControl(product)}
                      </td>
                      <td className="py-4 px-6 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {product.status !== 'draft' && product.status !== 'archived' && (
                            <Link
                              href={`${storefront}/shop/${product.slug}`}
                              target="_blank"
                              className="p-2 text-foreground/60 hover:text-foreground hover:bg-secondary/60 rounded-lg transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center"
                              title="View Storefront"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </Link>
                          )}
                          <Link
                            href={`/admin/products/${product.id}/edit`}
                            className="p-2 text-foreground/60 hover:text-foreground hover:bg-secondary/60 rounded-lg transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center"
                            title="Edit Item"
                          >
                            <Edit className="h-4 w-4" />
                          </Link>
                          <button
                            onClick={() => handleDelete(product.id, product.title)}
                            disabled={deletingId === product.id}
                            className="p-2 text-foreground/40 hover:text-destructive hover:bg-destructive/5 rounded-lg transition-colors disabled:opacity-50 cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
                            title="Delete Item"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile / Card view */}
        <div className="lg:hidden divide-y divide-border/10 text-xs">
          {filteredProducts.length === 0 ? (
            <div className="py-12 text-center text-foreground/45 uppercase font-bold tracking-widest">
              No products found matching criteria
            </div>
          ) : (
            filteredProducts.map((product) => {
              const primaryImg = product.images?.find((i) => i.is_primary)?.url || product.images?.[0]?.url || 'https://images.unsplash.com/photo-1523381210434-271e8be1f52b?auto=format&fit=crop&q=80&w=100'
              return (
                <div key={product.id} className="p-3.5 sm:p-4 space-y-3.5 hover:bg-secondary/5 transition-colors">
                  <div className="flex items-start gap-3.5">
                    <div className="relative h-16 w-12 overflow-hidden bg-secondary border border-border/10 rounded-lg flex-shrink-0 mt-0.5">
                      <Image
                        src={primaryImg}
                        alt={product.title}
                        fill
                        sizes="48px"
                        className="object-cover"
                      />
                    </div>
                    <div className="flex-grow space-y-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold uppercase tracking-wider block truncate text-xs leading-snug">
                          {product.title}
                        </span>
                        <span className="font-black text-xs sm:text-sm flex-shrink-0">
                          {currencySymbol}{product.price.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap text-[9px] font-bold text-foreground/45 uppercase tracking-wider">
                        <span>{product.brand?.name || 'Generic'}</span>
                        <span>•</span>
                        <span>{product.category?.name || 'Uncategorized'}</span>
                        <span>•</span>
                        <span>{product.size || 'OS'}</span>
                      </div>
                      <div className="flex justify-between items-center text-[10px] pt-1 gap-2 flex-wrap sm:flex-nowrap">
                        <span className="text-foreground/50 font-semibold uppercase text-[9px]">
                          Cond: {product.condition} • {product.color || 'Curated'}
                        </span>
                        {statusControl(product)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2.5 border-t border-border/10">
                    <span className="text-[9px] text-foreground/45 font-bold uppercase tracking-widest">
                      Views: {product.view_count}
                    </span>
                    <div className="flex items-center gap-2">
                      {product.status !== 'draft' && product.status !== 'archived' && (
                        <Link
                          href={`${storefront}/shop/${product.slug}`}
                          target="_blank"
                          className="px-2.5 py-1.5 border border-border/25 rounded-lg hover:bg-secondary/40 text-foreground/70 text-[10px] font-bold uppercase flex items-center gap-1 min-h-[38px]"
                          title="View Storefront"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>View</span>
                        </Link>
                      )}
                      <Link
                        href={`/admin/products/${product.id}/edit`}
                        className="px-3 py-1.5 border border-border/30 rounded-lg hover:bg-foreground hover:text-background text-foreground text-[10px] font-bold uppercase flex items-center gap-1 min-h-[38px]"
                        title="Edit Item"
                      >
                        <Edit className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </Link>
                      <button
                        onClick={() => handleDelete(product.id, product.title)}
                        disabled={deletingId === product.id}
                        className="p-2 border border-border/25 rounded-lg hover:bg-destructive/10 hover:text-destructive text-foreground/40 transition-colors cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
                        title="Delete Item"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* Floating Bulk Actions Dock */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 z-50 bg-foreground text-background p-3 sm:p-4 rounded-md shadow-2xl border border-border/40 flex flex-col sm:flex-row items-center justify-between gap-3 animate-slide-up pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center gap-2">
            <span className="bg-background text-foreground text-xs font-black px-2 py-0.5 rounded-full">
              {selectedIds.length}
            </span>
            <span className="text-xs font-bold uppercase tracking-wider">
              {selectedIds.length === 1 ? 'item selected' : 'items selected'}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-center w-full sm:w-auto">
            <button
              onClick={() => handleBulkStatusChange('available')}
              disabled={bulkWorking}
              className="px-2.5 py-1.5 bg-green-500 hover:bg-green-600 text-zinc-950 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all disabled:opacity-50 min-h-[36px] cursor-pointer"
            >
              Mark Available
            </button>
            <button
              onClick={() => handleBulkStatusChange('sold')}
              disabled={bulkWorking}
              className="px-2.5 py-1.5 bg-destructive hover:opacity-90 text-white text-[10px] font-black uppercase tracking-wider rounded-lg transition-all disabled:opacity-50 min-h-[36px] cursor-pointer"
            >
              Mark Sold
            </button>
            <button
              onClick={() => handleBulkStatusChange('reserved')}
              disabled={bulkWorking}
              className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-zinc-950 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all disabled:opacity-50 min-h-[36px] cursor-pointer"
            >
              Mark Reserved
            </button>
            <button
              onClick={handleBulkDelete}
              disabled={bulkWorking}
              className="px-3 py-1.5 border border-background/40 hover:bg-background/20 text-background text-[10px] font-black uppercase tracking-wider rounded-lg transition-all disabled:opacity-50 min-h-[36px] cursor-pointer"
            >
              Delete Selected
            </button>
            <button
              onClick={() => setSelectedIds([])}
              disabled={bulkWorking}
              className="p-1.5 text-background/60 hover:text-background transition-colors ml-1 cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
              title="Clear selection"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
