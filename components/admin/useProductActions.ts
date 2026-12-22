'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import type { ProductStatus } from '@/types'

type ProductRow = { id: string; title: string; status: ProductStatus }

export function useProductActions<T extends ProductRow>(initialProducts: T[]) {
  const [products, setProducts] = useState(initialProducts)
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  const locks = useRef(new Set<string>())
  const router = useRouter()

  // Acquire all IDs before starting the request, even for two events in one render.
  async function withProducts(ids: string[], action: () => Promise<void>) {
    if (!ids.length || ids.some((id) => locks.current.has(id))) return
    ids.forEach((id) => locks.current.add(id))
    setPending(new Set(locks.current))
    try {
      await action()
    } finally {
      ids.forEach((id) => locks.current.delete(id))
      setPending(new Set(locks.current))
    }
  }

  function changeStatus(target: T | T[], status: ProductStatus) {
    const bulk = Array.isArray(target)
    const rows = bulk ? target : [target]
    if (!rows.length || (!bulk && rows[0].status === status)) return
    const ids = rows.map((row) => row.id)
    const previous = new Map(rows.map((row) => [row.id, row.status]))
    return withProducts(ids, async () => {
      setProducts((curr) => curr.map((p) => previous.has(p.id) ? { ...p, status } : p))
      try {
        const res = await fetch(`/api/admin/products/${bulk ? 'bulk' : ids[0]}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bulk ? { ids, status } : { status }),
        })
        if (!res.ok) throw new Error('Could not update status')
        toast.success(`${bulk ? 'Updated ' + ids.length : rows[0].title} → ${status}`)
      } catch {
        // Other rows can be updated or deleted while this request is in flight.
        setProducts((curr) => curr.map((p) => {
          const original = previous.get(p.id)
          return original === undefined ? p : { ...p, status: original }
        }))
        toast.error('Could not update status')
        return
      }
      router.refresh()
    })
  }

  function deleteProducts(target: T | T[]) {
    const bulk = Array.isArray(target)
    const rows = bulk ? target : [target]
    if (!rows.length) return
    const ids = rows.map((row) => row.id)
    const label = bulk ? `${ids.length} selected drops` : `"${rows[0].title}"`
    if (!confirm(`Delete ${label}?`)) return
    return withProducts(ids, async () => {
      try {
        const res = await fetch(`/api/admin/products/${bulk ? 'bulk' : ids[0]}`, {
          method: 'DELETE',
          ...(bulk && {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids }),
          }),
        })
        if (!res.ok) throw new Error('Delete failed')
        setProducts((curr) => curr.filter((p) => !ids.includes(p.id)))
        toast.success(`Deleted ${label}`)
      } catch {
        toast.error('Could not delete ' + label)
        return
      }
      router.refresh()
    })
  }

  return { products, pending, changeStatus, deleteProducts }
}
