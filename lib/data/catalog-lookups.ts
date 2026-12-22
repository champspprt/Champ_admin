import type { SupabaseClient } from '@supabase/supabase-js'
import { cleanName, draft, type Lookup } from '@/lib/catalog'

type Table = 'brands' | 'categories'

// Read all pages, including names with custom slugs. A failed read must never
// be treated as an empty list, since that could create duplicates.
async function names(db: SupabaseClient, table: Table) {
  const items: Lookup[] = []
  const size = 500
  for (;;) {
    const { data, error } = await db.from(table).select('id,name').order('id')
      .range(items.length, items.length + size - 1)
    if (error || !data) throw Error('Could not check ' + table + '. Retry this row.')
    items.push(...data)
    if (data.length < size) return items
  }
}

export async function catalogDraft(db: SupabaseClient, row: string[]) {
  const [brands, categories] = await Promise.all([names(db, 'brands'), names(db, 'categories')])
  return draft(row, brands, categories)
}

async function createName(db: SupabaseClient, table: Table, name: string): Promise<string> {
  const key = cleanName(name).toLowerCase()
  const slug = key.replace(/[^a-z0-9 -]/g, '').replace(/[ -]+/g, '-').replace(/^-|-$/g, '')
  // Use a stable alternative for non-Latin names or unrelated slug collisions (H&M vs HM).
  const fallback = 'u-' + Array.from(key, char => char.codePointAt(0)!.toString(36)).join('-')
  for (const candidate of [slug, fallback].filter(Boolean)) {
    const { data, error } = await db.from(table).insert({ name, slug: candidate }).select('id').single()
    if (!error && data?.id) return data.id
    if (error?.code !== '23505') break
    // A concurrent import may have created this name since preview. Do not
    // overwrite an existing label or attach the product based on slug alone.
    const existing = await db.from(table).select('id,name').eq('slug', candidate).maybeSingle()
    if (existing.error || !existing.data) break
    if (cleanName(existing.data.name).toLowerCase() === key) return existing.data.id
  }
  throw Error('Could not save ' + table + '. Check permissions and retry this row.')
}

// Only called after duplicate and photo checks, never during preview.
export async function linkNewNames(db: SupabaseClient, parsed: ReturnType<typeof draft>) {
  const { product, additions } = parsed
  return {
    ...product,
    category_id: additions.category ? await createName(db, 'categories', additions.category) : product.category_id,
    brand_id: additions.brand ? await createName(db, 'brands', additions.brand) : product.brand_id,
  }
}
