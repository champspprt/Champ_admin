'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { CloudUpload, Plus } from 'lucide-react'
import { toast } from 'sonner'
import CatalogImage from '@/components/CatalogImage'
import type { DashboardProductRow } from '@/lib/data/admin-products'
import type { ProductStatus } from '@/types'

interface WaitlistItem {
  id: string
  email: string
  phone?: string | null
  created_at: string
  product?: { title?: string | null } | null
}

interface AdminDashboardClientProps {
  initialProducts: DashboardProductRow[]
  waitlist: WaitlistItem[]
  currencySymbol: string
}

const STATUS_OPTIONS: ProductStatus[] = ['available', 'reserved', 'sold', 'draft', 'archived']

const STATUS_DOT: Record<ProductStatus, string> = {
  available: 'bg-emerald-500',
  reserved: 'bg-amber-500',
  sold: 'bg-rose-500',
  draft: 'bg-muted-foreground/60',
  archived: 'bg-sky-500',
}

export default function AdminDashboardClient({
  initialProducts,
  waitlist,
  currencySymbol,
}: AdminDashboardClientProps) {
  const [products, setProducts] = useState<DashboardProductRow[]>(initialProducts)

  const stats = useMemo(() => {
    const available = products.filter((p) => p.status === 'available')
    const sold = products.filter((p) => p.status === 'sold')
    return {
      total: products.length,
      salesValue: sold.reduce((sum, p) => sum + Number(p.price || 0), 0),
      catalogValue: available.reduce((sum, p) => sum + Number(p.price || 0), 0),
      waitlistCount: waitlist.length,
    }
  }, [products, waitlist.length])

  const recentProducts = useMemo(() => products.slice(0, 6), [products])
  const recentWaitlist = useMemo(() => waitlist.slice(0, 5), [waitlist])

  const handleStatusChange = async (id: string, nextStatus: ProductStatus) => {
    const previous = products.find((p) => p.id === id)
    if (!previous || previous.status === nextStatus) return

    setProducts((curr) => curr.map((p) => (p.id === id ? { ...p, status: nextStatus } : p)))

    try {
      const res = await fetch(`/api/admin/products/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      })
      if (!res.ok) throw new Error('Update failed')
      toast.success(`${previous.title} → ${nextStatus}`)
    } catch {
      setProducts((curr) => curr.map((p) => (p.id === id ? { ...p, status: previous.status } : p)))
      toast.error('Could not update status')
    }
  }

  const kpis = [
    { label: 'Total items', value: stats.total.toLocaleString('en-IN'), dot: true },
    { label: 'Total sold', value: `${currencySymbol}${stats.salesValue.toLocaleString('en-IN')}` },
    { label: 'Stock value', value: `${currencySymbol}${stats.catalogValue.toLocaleString('en-IN')}` },
    { label: 'Waitlist', value: stats.waitlistCount.toLocaleString('en-IN') },
  ]

  return (
    <div className="space-y-7 acs-view-enter">
      {/* Clear header with Quick upload + highlighted Add product */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[32px] font-semibold leading-tight">
            Dashboard
          </h1>
          <p className="text-[13.5px] text-muted-foreground mt-1">
            Update item status or check buyers waiting for drops.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2.5 w-full sm:w-auto shrink-0">
          <Link
            href="/admin/quick-upload"
            className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-[10px] border border-border bg-card hover:bg-secondary text-[13.5px] font-medium text-foreground transition-colors whitespace-nowrap"
          >
            <CloudUpload className="w-4 h-4 shrink-0" />
            <span>Quick upload</span>
          </Link>
          <Link
            href="/admin/products/new"
            className="lime-btn !min-h-[42px] !px-4 !rounded-[10px] whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0 stroke-[2.4]" />
            <span>Add product</span>
          </Link>
        </div>
      </div>

      {/* 4 Flat Swiss KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="rounded-xl p-4 sm:p-5 bg-card border border-border transition-colors hover:border-foreground/20"
          >
            <div className="flex items-center gap-2 text-[12.5px] text-muted-foreground font-medium">
              {k.dot && <span className="w-1.5 h-1.5 rounded-full bg-[#cdf950] shrink-0" aria-hidden="true" />}
              <span>{k.label}</span>
            </div>
            <div className="font-mono-num text-[24px] sm:text-[28px] font-semibold tracking-tight leading-none mt-3 truncate">
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Two-Column Action Focus */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-5">
        <section className="min-w-0 rounded-xl bg-card border border-border overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border">
            <h2 className="text-[14px] font-semibold">Recent drops</h2>
            <Link
              href="/admin/products"
              className="text-[12.5px] font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              View all →
            </Link>
          </div>

          <div className="divide-y divide-border">
            {recentProducts.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-[14px] font-medium">No products yet</p>
                <p className="text-[13px] text-muted-foreground">Add your first drop to start managing inventory.</p>
                <Link href="/admin/products/new" className="lime-btn inline-flex">
                  <Plus className="w-4 h-4" />
                  <span>Add first drop</span>
                </Link>
              </div>
            ) : (
              recentProducts.map((product) => {
                const imgUrl =
                  product.images?.find((i) => i.is_primary)?.url || product.images?.[0]?.url
                return (
                  <div
                    key={product.id}
                    className="flex items-center gap-3.5 px-4 sm:px-5 py-3 hover:bg-secondary/40 transition-colors min-h-[64px]"
                  >
                    <Link
                      href={`/admin/products/${product.id}/edit`}
                      className="relative w-11 h-11 rounded-lg bg-secondary border border-border overflow-hidden shrink-0"
                    >
                      {imgUrl ? (
                        <CatalogImage
                          src={imgUrl}
                          alt={product.title}
                          fill
                          sizes="44px"
                          className="object-cover"
                        />
                      ) : (
                        <div className="w-full h-full grid place-items-center text-[11px] font-medium text-muted-foreground">
                          —
                        </div>
                      )}
                    </Link>

                    <Link
                      href={`/admin/products/${product.id}/edit`}
                      className="flex-1 min-w-0"
                    >
                      <div className="text-[14px] font-medium truncate leading-snug">{product.title}</div>
                      <div className="text-[12.5px] text-muted-foreground font-mono-num truncate mt-0.5 flex items-center gap-1.5">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[product.status]}`}
                          aria-hidden="true"
                        />
                        <span>
                          {currencySymbol}
                          {Number(product.price).toLocaleString('en-IN')}
                          {product.size ? ` · ${product.size}` : ''}
                        </span>
                      </div>
                    </Link>

                    <select
                      id={`dash-status-${product.id}`}
                      name={`status-${product.id}`}
                      aria-label={`Status for ${product.title}`}
                      value={product.status}
                      onChange={(e) => handleStatusChange(product.id, e.target.value as ProductStatus)}
                      className="acs-select shrink-0 w-auto"
                    >
                      {STATUS_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                )
              })
            )}
          </div>
        </section>

        <section className="min-w-0 rounded-xl bg-card border border-border overflow-hidden h-fit">
          <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border">
            <h2 className="text-[14px] font-semibold">Waitlist</h2>
            <Link
              href="/admin/waitlist"
              className="text-[12.5px] font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              View all →
            </Link>
          </div>

          <div className="divide-y divide-border">
            {recentWaitlist.length === 0 ? (
              <div className="p-10 text-center space-y-1">
                <p className="text-[14px] font-medium">All caught up</p>
                <p className="text-[13px] text-muted-foreground">No buyers waiting right now.</p>
              </div>
            ) : (
              recentWaitlist.map((entry) => (
                <div key={entry.id} className="px-4 sm:px-5 py-3.5 hover:bg-secondary/40 transition-colors">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[13.5px] font-medium truncate">{entry.email}</p>
                    <span className="text-[12px] text-muted-foreground shrink-0">
                      {new Date(entry.created_at).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </span>
                  </div>
                  <p className="text-[12.5px] text-muted-foreground truncate mt-0.5">
                    {entry.product?.title || 'Unknown product'}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
