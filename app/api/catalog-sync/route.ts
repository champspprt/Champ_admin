import { timingSafeEqual } from 'node:crypto'
import { head } from '@vercel/blob'
import { createClient } from '@supabase/supabase-js'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { columns, draft } from '@/lib/catalog'
import { catalogDraft, linkNewNames } from '@/lib/data/catalog-lookups'
import { blobKey, chunk, filePattern, mediaUrl, receivePart } from '@/lib/catalog-media'
import { recordPipelineEvent } from '@/lib/quick-upload/pipeline'

export const maxDuration = 60
export const runtime = 'nodejs'
const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const requestSchema = z.object({
  action: z.enum(['check', 'finish']),
  row: z.array(z.string().max(20000)).length(columns.length),
  id: z.string().uuid(),
  photos: z.array(z.string().regex(filePattern)).max(12).default([]),
})
const partSchema = z.object({
  upload: z.string().uuid(),
  part: z.number().int().min(0).max(9),
  size: z.number().int().positive().max(10 * chunk),
})

export async function POST(req: NextRequest) {
  const secret = process.env.CATALOG_SYNC_SECRET?.trim()
  const actual = Buffer.from(req.headers.get('authorization') || '')
  const expected = Buffer.from('Bearer ' + secret)
  if (!secret || secret.length < 32 || actual.length !== expected.length ||
    !timingSafeEqual(actual, expected)) return reply({ error: 'Check catalog sync secret.' }, 403)

  const key = process.env.CATALOG_SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!key || !url || !(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID))
    return reply({ error: 'Configure private Blob and the server Supabase key in Admin.' }, 503)
  let stage = 'request'
  try {
    const part = req.headers.get('x-acs-photo')
    if (part) {
      const { upload, part: index, size } = partSchema.parse(JSON.parse(part))
      stage = 'photo-request'
      const photo = await receivePart(Buffer.from(await req.arrayBuffer()), upload, index, size, step => { stage = step })
      return reply({ photo })
    }
    const { action, row, id, photos } = requestSchema.parse(await req.json())
    stage = 'database-connection'
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
    const parsed = draft(row, [], [])
    if (!parsed.validId || !row[1] || !parsed.files.length || parsed.files.length > 12 ||
        parsed.issues.includes('Invalid image link')) return reply({ error: 'Check product ID and images.' }, 400)
    stage = 'product-lookup'
    const { data: existing, error } = await db.from('products')
      .select('id,status,product_images(r2_key,sort_order)').eq('slug', parsed.product.slug).maybeSingle()
    if (error) throw error
    // Resume only this exact draft if a prior response was lost between the two inserts.
    if (existing && (existing.id !== id || existing.status !== 'draft'))
      return reply({ existing: true })
    if (existing?.product_images?.length) {
      const saved = existing.product_images
      if (saved.length !== parsed.files.length ||
        !saved.every((p: {r2_key: string; sort_order: number}) => p.r2_key === blobKey(photos[p.sort_order])))
        return reply({ error: 'Image list changed. Review draft in Admin.' }, 409)
      return reply({ confirmed: true })
    }
    if (action === 'check') {
      stage = 'brand-category-lookup'
      const { product, issues, additions } = await catalogDraft(db, row)
      const planned = Object.entries(additions).map(([field, name]) => 'New ' + field + ' · ' + name)
      await recordPipelineEvent(
        {
          code: row[0],
          stage: 'catalog_syncing',
          title: product.title || null,
          catalog_sync_status: 'SYNCING',
          catalog_added_at: new Date().toISOString(),
          last_error: null,
        },
        db,
      )
      return reply({ price: product.price, issues: [...issues, ...planned], ready: true })
    }
    if (photos.length !== parsed.files.length || new Set(photos).size !== photos.length)
      return reply({ error: 'Missing private images.' }, 400)
    stage = 'blob-verification'
    for (const name of photos) {
      const info = await head('catalog/' + name)
      if (info.contentType !== 'image/webp' || !info.size) throw Error('Photo missing')
    }
    const records = photos.map((name, index) => ({
      product_id: id, r2_key: blobKey(name), url: mediaUrl(req.nextUrl.origin, name),
      sort_order: index, is_primary: index === 0,
    }))
    if (!existing) {
      stage = 'brand-category-save'
      const product = await linkNewNames(db, await catalogDraft(db, row))
      stage = 'draft-insert'
      const result = await db.from('products').insert({ ...product, id })
      if (result.error) throw result.error
    }
    stage = 'image-link-insert'
    const images = await db.from('product_images').insert(records).select('r2_key,sort_order')
    if (images.error || images.data?.length !== photos.length ||
      !images.data.every(p => records[p.sort_order]?.r2_key === p.r2_key)) throw Error('Check draft images')
    await recordPipelineEvent(
      {
        code: row[0],
        stage: 'draft',
        title: parsed.product.title || null,
        photo_count: photos.length,
        catalog_sync_status: 'SYNCED',
        product_id: id,
        db_imported_at: new Date().toISOString(),
        last_error: null,
      },
      db,
    )
    return reply({ confirmed: true })
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return reply({ error: 'Check request and catalog values.' }, 400)
    // Only log fixed stage names and recognised service codes, never photos or tokens.
    const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : ''
    const reason = /^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(code) ? code :
      error instanceof Error && /^(Missing|Incomplete) photo segment$/.test(error.message)
        ? 'segment-unavailable' : 'unconfirmed'
    console.error('Catalog sync failed', { stage, reason })
    return reply({ error: 'Catalog sync failed.', stage, reason }, 502)
  }
}
