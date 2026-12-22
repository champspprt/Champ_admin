import { NextResponse } from 'next/server'
import { del, list } from '@vercel/blob'
import { isAdminAuthenticated } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/server'
import { blobKey, filePattern } from '@/lib/catalog-media'

export const dynamic = 'force-dynamic'

function isSafeBlobPath(path: string): boolean {
  if (path.startsWith('catalog/')) {
    return filePattern.test(path.slice('catalog/'.length))
  }
  if (path.startsWith('catalog-inbox/')) {
    return /^catalog-inbox\/[\w-]+\/\d+$/.test(path)
  }
  return false
}

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({
      configured: false,
      files: [],
      truncated: false,
    })
  }

  try {
    const supabase = await createAdminClient()

    const [blobResult, dbResult] = await Promise.all([
      (async () => {
        const blobs: Array<{ pathname: string; size: number; uploadedAt: string }> = []
        let cursor: string | undefined
        let pages = 0
        let truncated = false
        while (pages < 10) {
          const page = await list({ cursor, limit: 1000 })
          for (const b of page.blobs) {
            blobs.push({
              pathname: b.pathname,
              size: Number(b.size || 0),
              uploadedAt: new Date(b.uploadedAt).toISOString(),
            })
          }
          pages += 1
          if (!page.hasMore || !page.cursor) break
          cursor = page.cursor
          if (pages === 10) truncated = true
        }
        return { blobs, truncated }
      })(),
      supabase
        .from('product_images')
        .select('r2_key, product_id, product:products(id, title, status)')
        .like('r2_key', 'blob:%'),
    ])

    const refMap = new Map<
      string,
      { productId: string; productTitle: string; productStatus: string }
    >()

    if (!dbResult.error && dbResult.data) {
      for (const row of dbResult.data as Array<{
        r2_key: string
        product_id: string
        product:
          | { id: string; title: string; status: string }
          | Array<{ id: string; title: string; status: string }>
          | null
      }>) {
        const prod = Array.isArray(row.product) ? row.product[0] : row.product
        if (row.r2_key && prod) {
          refMap.set(row.r2_key, {
            productId: prod.id,
            productTitle: prod.title,
            productStatus: prod.status,
          })
        }
      }
    }

    const files = blobResult.blobs
      .map((b) => {
        const isTemp = b.pathname.startsWith('catalog-inbox/')
        const name = b.pathname.split('/').pop() || b.pathname
        const isCatalogImage = b.pathname.startsWith('catalog/') && filePattern.test(name)
        const ref = isCatalogImage ? refMap.get(blobKey(name)) : undefined

        return {
          pathname: b.pathname,
          name,
          size: b.size,
          uploadedAt: b.uploadedAt,
          kind: isTemp ? ('temp' as const) : ('catalog' as const),
          previewUrl: isCatalogImage
            ? `/api/admin/storage/blob/preview?path=${encodeURIComponent(b.pathname)}`
            : null,
          isOrphaned: isTemp ? true : !ref,
          productId: ref?.productId || null,
          productTitle: ref?.productTitle || null,
          productStatus: ref?.productStatus || null,
        }
      })
      .sort((a, b) => Date.parse(b.uploadedAt) - Date.parse(a.uploadedAt))

    return NextResponse.json({
      configured: true,
      files,
      truncated: blobResult.truncated,
    })
  } catch (err) {
    console.error('Vercel Blob list error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to list Vercel Blob files.' },
      { status: 500 },
    )
  }
}

export async function DELETE(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: 'Vercel Blob is not configured.' }, { status: 400 })
  }

  try {
    const body = (await request.json()) as { paths?: unknown }
    const requested = Array.isArray(body.paths)
      ? [...new Set(body.paths.filter((p): p is string => typeof p === 'string' && isSafeBlobPath(p)))]
      : []

    if (requested.length === 0) {
      return NextResponse.json({ error: 'No valid blob paths provided.' }, { status: 400 })
    }
    if (requested.length > 100) {
      return NextResponse.json({ error: 'Delete up to 100 blobs at a time.' }, { status: 400 })
    }

    // Refuse to delete any catalog blob still referenced by a product in Supabase
    const catalogKeys = requested
      .filter((p) => p.startsWith('catalog/'))
      .map((p) => blobKey(p.slice('catalog/'.length)))

    const supabase = await createAdminClient()
    const protectedKeys = new Set<string>()
    if (catalogKeys.length > 0) {
      const { data, error } = await supabase
        .from('product_images')
        .select('r2_key')
        .in('r2_key', catalogKeys)
      if (error) throw error
      for (const row of data ?? []) {
        if (row.r2_key) protectedKeys.add(row.r2_key)
      }
    }

    const safeToDelete = requested.filter((p) => {
      if (!p.startsWith('catalog/')) return true
      return !protectedKeys.has(blobKey(p.slice('catalog/'.length)))
    })

    if (safeToDelete.length === 0) {
      return NextResponse.json(
        { error: 'Selected files are still linked to products.' },
        { status: 409 },
      )
    }

    await del(safeToDelete)

    return NextResponse.json({
      deletedCount: safeToDelete.length,
      deletedPaths: safeToDelete,
      skippedLinked: requested.length - safeToDelete.length,
    })
  } catch (err) {
    console.error('Vercel Blob delete error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete blobs.' },
      { status: 500 },
    )
  }
}
