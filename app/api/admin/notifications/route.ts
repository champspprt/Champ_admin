import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { getAdminUser } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/server'
import { callScript, scriptConfig } from '@/lib/quick-upload/script'
import { ownerStore } from '@/lib/quick-upload/owner'
import { uploadHistory } from '@/lib/quick-upload/google'
import { stages, track, type ProductRow, type Snapshot } from '@/lib/quick-upload/tracking'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const key = z.string().regex(/^[\w-]+$/)
const scriptResponse = z.object({
  target: z.object({ root: key, sheet: key }),
  uploads: z.array(
    z.object({
      code: z.string(),
      status: z.string(),
      photos: z.number(),
      voice: z.boolean(),
    }),
  ),
  catalog: z
    .array(z.object({ code: z.string(), title: z.string(), cover: z.boolean() }))
    .nullable(),
  catalogError: z.boolean().optional(),
})

async function fetchSheetsSnapshot(userId: string) {
  const script = scriptConfig(process.env)
  if (script) {
    if (script.issue) throw Error('Configuration')
    const result = scriptResponse.parse(
      await callScript(script.url, script.secret, { action: 'tracking' }),
    )
    if (script.root && (script.root !== result.target.root || script.sheet !== result.target.sheet)) {
      throw Error('Wrong sheet')
    }
    return result
  }

  const reqHeaders = await headers()
  const protocol = reqHeaders.get('x-forwarded-proto') === 'http' ? 'http' : 'https'
  const store = await ownerStore(`${protocol}://${reqHeaders.get('host')}`, userId)
  const connection = await store.read()
  const token = await store.access(connection)
  return {
    target: connection.target,
    uploads: await uploadHistory(token, connection.target.sheet),
    catalog: null,
    catalogError: false,
  }
}

async function fetchImportedProducts() {
  const db = await createAdminClient()
  const { data, error } = await db
    .from('products')
    .select('id,slug,title,status,created_at')
    .like('slug', 'catalog-%')
    .order('created_at', { ascending: false })
    .limit(200)

  if (error) throw error
  return (data ?? []) as ProductRow[]
}

export async function GET() {
  const user = await getAdminUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const [google, products] = await Promise.allSettled([
    fetchSheetsSnapshot(user.id),
    fetchImportedProducts(),
  ])

  const snapshot: Snapshot = { uploads: null, catalog: null, products: null, warnings: [] }

  if (google.status === 'fulfilled') {
    snapshot.uploads = google.value.uploads
    snapshot.sheet = google.value.target.sheet
    snapshot.catalog = google.value.catalog
    if (!google.value.catalog && google.value.catalogError) {
      snapshot.warnings.push('Catalog sheet unavailable.')
    }
  } else {
    snapshot.warnings.push('Sheet sync unavailable — showing database statuses only.')
  }

  if (products.status === 'fulfilled') {
    snapshot.products = products.value
  } else {
    snapshot.warnings.push('Database unavailable.')
  }

  const tracked = track(snapshot, [])
  const items = tracked.slice(0, 30).map((row) => ({
    code: row.code,
    title: row.product?.title || row.catalog?.title || '',
    stage: row.stage,
    label: stages[row.stage],
    issue: row.issue || '',
    productId: row.product?.id || '',
    created: row.created,
  }))

  return NextResponse.json({
    items,
    warnings: snapshot.warnings,
    checkedAt: Date.now(),
  })
}
