import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { z } from 'zod'
import { getAdminUser } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/server'
import { callScript, scriptConfig } from '@/lib/quick-upload/script'
import { ownerStore } from '@/lib/quick-upload/owner'
import { uploadHistory } from '@/lib/quick-upload/google'
import type { ProductRow, Snapshot } from '@/lib/quick-upload/tracking'
import Tracker from './Tracker'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const key = z.string().regex(/^[\w-]+$/)
const response = z.object({
  target: z.object({ root: key, sheet: key }),
  uploads: z.array(z.object({
    code: z.string(), status: z.string(), photos: z.number(), voice: z.boolean(),
  })),
  catalog: z.array(z.object({ code: z.string(), title: z.string(), cover: z.boolean() })).nullable(),
  catalogError: z.boolean().optional(),
})

async function sheets(user: string) {
  const script = scriptConfig(process.env)
  if (script) {
    if (script.issue) throw Error('Configuration')
    const result = response.parse(await callScript(script.url, script.secret, { action: 'tracking' }))
    if (script.root && (script.root !== result.target.root || script.sheet !== result.target.sheet))
      throw Error('Wrong sheet')
    return result
  }
  const request = await headers()
  const protocol = request.get('x-forwarded-proto') === 'http' ? 'http' : 'https'
  const store = await ownerStore(protocol + '://' + request.get('host'), user)
  const connection = await store.read()
  const token = await store.access(connection)
  return { target: connection.target, uploads: await uploadHistory(token, connection.target.sheet),
    catalog: null, catalogError: false }
}

async function importedProducts() {
  const db = await createAdminClient()
  const rows: ProductRow[] = []
  for (;;) {
    const { data, error } = await db.from('products')
      .select('id,slug,title,status,created_at').like('slug', 'catalog-%')
      .order('id').range(rows.length, rows.length + 499)
    if (error) throw error
    rows.push(...data)
    if (data.length < 500) return rows
  }
}

export default async function Page() {
  const user = await getAdminUser()
  if (!user) redirect('/admin/login')
  const [google, products] = await Promise.allSettled([sheets(user.id), importedProducts()])
  const snapshot: Snapshot = { uploads: null, catalog: null, products: null, warnings: [] }
  if (google.status === 'fulfilled') {
    const { uploads, catalog, target, catalogError } = google.value
    snapshot.uploads = uploads
    snapshot.sheet = target.sheet
    snapshot.catalog = catalog
    if (!catalog) snapshot.warnings.push(catalogError
      ? 'Catalog unavailable. Check the private Products tab and its headers.'
      : 'Catalog rows are not connected. Imported products still appear from the database.')
  } else {
    snapshot.warnings.push('Shared sheet status unavailable. Check the connection and the tracking version of the upload script.')
  }
  if (products.status === 'fulfilled') snapshot.products = products.value
  else snapshot.warnings.push('Database unavailable. Draft and store statuses cannot be verified.')
  return <Tracker key={user.id} owner={user.id} snapshot={snapshot} />
}
