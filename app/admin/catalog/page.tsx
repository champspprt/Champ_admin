import { redirect } from 'next/navigation'
import { isAdminAuthenticated } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/server'
import { getCategories } from '@/lib/data/categories'
import { getBrands } from '@/lib/data/brands'
import Catalog from './Catalog'

export default async function Page() {
  if (!(await isAdminAuthenticated())) redirect('/admin/login')
  const db = await createAdminClient()
  const [brands, categories, existing] = await Promise.all([
    getBrands(),
    getCategories(),
    db.from('products').select('id,slug').like('slug', 'catalog-%'),
  ])
  if (existing.error) throw Error('Cannot check imported products')
  return (
    <Catalog
      clientId={process.env.GOOGLE_CLIENT_ID || ''}
      brands={brands}
      categories={categories}
      existing={Object.fromEntries(existing.data.map((p) => [p.slug, p.id]))}
    />
  )
}
