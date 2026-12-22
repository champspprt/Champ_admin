import { removeBlobKeys } from '@/lib/catalog-media'
import { createAdminClient } from '@/lib/supabase/server'
import { type Product, type ProductStatus } from '@/types'

// ---------- READ ----------

export async function adminGetAllProducts(): Promise<Product[]> {
  const supabase = await createAdminClient()
  const { data, error } = await supabase
    .from('products')
    .select('*, category:categories(*), brand:brands(*), images:product_images(*)')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('adminGetAllProducts error:', error)
    return []
  }
  return data as Product[]
}

export interface DashboardProductRow {
  id: string
  title: string
  slug: string
  price: number
  size: string | null
  status: ProductStatus
  created_at: string
  sold_at: string | null
  brand?: { name: string } | null
  images?: Array<{ url: string; is_primary: boolean; sort_order: number }>
}

/** Lightweight query for the Dashboard — skips descriptions, categories & extra fields for faster TTFB. */
export async function adminGetDashboardProducts(): Promise<DashboardProductRow[]> {
  const supabase = await createAdminClient()
  const { data, error } = await supabase
    .from('products')
    .select('id, title, slug, price, size, status, created_at, sold_at, brand:brands(name), images:product_images(url, is_primary, sort_order)')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('adminGetDashboardProducts error:', error)
    return []
  }
  return (data ?? []) as unknown as DashboardProductRow[]
}

export async function adminGetProductById(id: string): Promise<Product | null> {
  const supabase = await createAdminClient()
  const { data, error } = await supabase
    .from('products')
    .select('*, category:categories(*), brand:brands(*), images:product_images(*)')
    .eq('id', id)
    .maybeSingle()

  if (error) {
    console.error('adminGetProductById error:', error)
    return null
  }
  return data as Product
}

// ---------- CREATE ----------

export interface CreateProductPayload {
  title: string
  slug: string
  description?: string | null
  price: number
  category_id?: string | null
  brand_id?: string | null
  condition: 'new' | 'excellent' | 'good' | 'fair'
  size?: string | null
  color?: string | null
  status: ProductStatus
  images?: Array<{ url: string; r2_key: string; sort_order: number; is_primary: boolean }>
}

export async function adminCreateProduct(payload: CreateProductPayload): Promise<{ data: Product | null; error: string | null }> {
  const supabase = await createAdminClient()
  const { data: product, error: productError } = await supabase
    .from('products')
    .insert({
      title: payload.title,
      slug: payload.slug,
      description: payload.description ?? null,
      price: payload.price,
      category_id: payload.category_id ?? null,
      brand_id: payload.brand_id ?? null,
      condition: payload.condition,
      size: payload.size ?? null,
      color: payload.color ?? null,
      status: payload.status,
    })
    .select()
    .single()

  if (productError) return { data: null, error: productError.message }

  if (payload.images && payload.images.length > 0) {
    const imageRows = payload.images.map((img, i) => ({
      product_id: product.id,
      url: img.url,
      r2_key: img.r2_key,
      sort_order: img.sort_order ?? i,
      is_primary: img.is_primary ?? i === 0,
    }))
    await supabase.from('product_images').insert(imageRows)
  }

  return { data: product as Product, error: null }
}

// ---------- UPDATE ----------

export interface UpdateProductPayload {
  title?: string
  slug?: string
  description?: string | null
  price?: number
  category_id?: string | null
  brand_id?: string | null
  condition?: 'new' | 'excellent' | 'good' | 'fair'
  size?: string | null
  color?: string | null
  status?: ProductStatus
  images?: Array<{ url: string; r2_key: string; sort_order: number; is_primary: boolean }>
}

export async function adminUpdateProduct(
  id: string,
  payload: UpdateProductPayload
): Promise<{ data: Product | null; error: string | null }> {
  const { images, ...productData } = payload
  const now = new Date().toISOString()
  const supabase = await createAdminClient()
  
  const updateData = {
    ...productData,
    updated_at: now,
    ...(payload.status === 'sold' && { sold_at: now }),
    ...(payload.status === 'archived' && { archived_at: now }),
  }

  const { data, error } = await supabase
    .from('products')
    .update(updateData)
    .eq('id', id)
    .select()
    .single()

  if (error) return { data: null, error: error.message }

  // If images are provided in the payload, synchronize the product_images table
  if (images !== undefined) {
    const { data: existingImages, error: readError } = await supabase
      .from('product_images')
      .select('r2_key')
      .eq('product_id', id)
    if (readError) return { data: null, error: readError.message }
    const newKeys = new Set(images.map(img => img.r2_key))
    const removedKeys = (existingImages || []).map(img => img.r2_key as string)
      .filter(key => key && !newKeys.has(key))

    // 1. Delete existing database references to images for this product
    const { error: deleteError } = await supabase
      .from('product_images')
      .delete()
      .eq('product_id', id)

    if (deleteError) {
      return { data: null, error: deleteError.message }
    }

    // 2. Insert the updated image rows
    if (images.length > 0) {
      const imageRows = images.map((img, i) => ({
        product_id: id,
        url: img.url,
        r2_key: img.r2_key,
        sort_order: img.sort_order ?? i,
        is_primary: img.is_primary ?? i === 0,
      }))
      const { error: insertError } = await supabase
        .from('product_images')
        .insert(imageRows)

      if (insertError) {
        return { data: null, error: insertError.message }
      }
    }
    await cleanProductFiles(supabase, removedKeys)
  }

  return { data: data as Product, error: null }
}

// ---------- DELETE ----------

export async function adminDeleteProduct(id: string): Promise<{ error: string | null }> {
  const supabase = await createAdminClient()

  // 1. Fetch old images to delete from Storage
  const { data: images, error: fetchError } = await supabase
    .from('product_images')
    .select('r2_key')
    .eq('product_id', id)

  if (fetchError) {
    console.error('Error fetching product images for deletion:', fetchError)
  }

  const { error } = await supabase.from('products').delete().eq('id', id)
  if (error) return { error: error.message }
  await cleanProductFiles(supabase, (images || []).map(image => image.r2_key))
  return { error: null }
}

// Only clean up detached objects. Existing Supabase images keep their original storage provider.
export async function cleanProductFiles(
  db: Awaited<ReturnType<typeof createAdminClient>>,
  keys: string[],
) {
  const candidates = [...new Set(keys.filter(Boolean))]
  if (!candidates.length) return
  try {
    const { data, error } = await db.from('product_images').select('r2_key').in('r2_key', candidates)
    if (error) throw error
    const retained = new Set(data.map(row => row.r2_key))
    const unused = candidates.filter(key => !retained.has(key))
    await removeBlobKeys(unused)
    const legacy = unused.filter(key => !key.startsWith('blob:'))
    if (legacy.length) {
      const result = await db.storage.from(process.env.SUPABASE_STORAGE_BUCKET || 'product-images')
        .remove(legacy)
      if (result.error) throw result.error
    }
  } catch {
    console.warn('Review detached product image storage.')
  }
}
