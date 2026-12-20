import { isAdminAuthenticated } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/server'
import { columns, draft } from '@/lib/catalog'
import { getBrands } from '@/lib/data/brands'
import { getCategories } from '@/lib/data/categories'
import { z } from 'zod'

export const maxDuration = 60

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) return new Response(null, { status: 401 })
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return new Response(null, { status: 403 })
  const form = await request.formData()
  const row = z.array(z.string().max(20000)).length(columns.length).safeParse(form.getAll('cell'))
  if (!row.success) return Response.json({ error: 'Invalid row' }, { status: 400 })
  const [brands, categories, db] = await Promise.all([
    getBrands(),
    getCategories(),
    createAdminClient(),
  ])
  const { product, files, validId, issues } = draft(row.data, brands, categories)
  const photos = form.getAll('photo')
  if (!validId || photos.length !== files.length || issues.includes('Invalid image link'))
    return Response.json({ error: 'Check ID and photos' }, { status: 400 })
  const bucket = db.storage.from(process.env.SUPABASE_STORAGE_BUCKET || 'product-images')
  const paths: string[] = []
  let created: string | undefined
  try {
    const existing = await db.from('products').select('id').eq('slug', product.slug).maybeSingle()
    if (existing.error) throw existing.error
    if (existing.data) return Response.json({ id: existing.data.id, existing: true })
    for (const file of photos) {
      if (!(file instanceof File) || !file.size || !/^image\/(jpeg|png|webp)$/.test(file.type))
        throw Error('Unsupported image')
      const path = 'products/' + crypto.randomUUID() + '.' + file.type.slice(6)
      const upload = await bucket.upload(path, file, { contentType: file.type })
      if (upload.error) throw upload.error
      paths.push(path)
    }
    const saved = await db.from('products').insert(product).select('id').single()
    if (saved.error) throw saved.error
    created = saved.data.id
    if (paths.length) {
      const attached = await db.from('product_images').insert(
        paths.map((path, i) => ({
          product_id: created,
          r2_key: path,
          url: bucket.getPublicUrl(path).data.publicUrl,
          sort_order: i,
          is_primary: i === 0,
        })),
      )
      if (attached.error) throw attached.error
    }
    return Response.json({ id: created })
  } catch (error) {
    if (created) {
      const rollback = await db
        .from('products')
        .delete()
        .eq('id', created)
        .eq('status', 'draft')
        .select('id')
      if (!rollback.data?.length)
        return Response.json(
          { error: 'Check incomplete draft in Products before retrying.' },
          { status: 500 },
        )
    }
    if (paths.length) await bucket.remove(paths)
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Save failed. Check inventory and storage permissions.',
      },
      { status: 400 },
    )
  }
}
