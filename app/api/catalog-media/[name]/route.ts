import { get } from '@vercel/blob'
import { getAdminUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { blobKey, canView, filePattern } from '@/lib/catalog-media'

export const dynamic = 'force-dynamic'
const headers = {
  'Cache-Control': 'private, no-store, max-age=0',
  'Vercel-CDN-Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Cookie',
}
const missing = () => new Response(null, { status: 404, headers })

export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params
  if (!filePattern.test(name)) return missing()
  try {
    // Fast path for public storefront photos: skip the Supabase auth roundtrip
    // when the image is already attached to a viewable product.
    const db = await createClient()
    const { data, error } = await db.from('product_images').select('products!inner(status)')
      .eq('r2_key', blobKey(name)).in('products.status', ['available', 'reserved', 'sold']).limit(1).maybeSingle()
    const product = Array.isArray(data?.products) ? data.products[0] : data?.products
    if (error || !canView(false, product?.status)) {
      // The editor also needs to preview newly uploaded, draft, or archived images.
      const admin = !!(await getAdminUser())
      if (!admin) return missing()
    }
    const file = await get('catalog/' + name, { access: 'private' })
    if (!file?.stream) return missing()
    return new Response(file.stream, { headers: { ...headers, 'Content-Type': 'image/webp' } })
  } catch {
    return missing()
  }
}
