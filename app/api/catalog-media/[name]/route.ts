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
    // The editor also needs to preview a newly uploaded, not-yet-attached image.
    const admin = !!(await getAdminUser())
    if (!admin) {
      const db = await createClient()
      const { data, error } = await db.from('product_images').select('products!inner(status)')
        .eq('r2_key', blobKey(name)).in('products.status', ['available', 'reserved', 'sold']).limit(1).maybeSingle()
      const product = Array.isArray(data?.products) ? data.products[0] : data?.products
      if (error || !canView(admin, product?.status)) return missing()
    }
    const file = await get('catalog/' + name, { access: 'private' })
    if (!file?.stream) return missing()
    return new Response(file.stream, { headers: { ...headers, 'Content-Type': 'image/webp' } })
  } catch {
    return missing()
  }
}
