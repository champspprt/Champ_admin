import { headers } from 'next/headers'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/server'
import { callScript, scriptConfig, ScriptError } from './script'
import { ownerStore } from './owner'
import { uploadHistory } from './google'
import { readPipelineRows } from './pipeline'
import type { ProductRow, Snapshot } from './tracking'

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
    .array(
      z.object({
        code: z.string(),
        title: z.string(),
        cover: z.boolean(),
        syncStatus: z.string().optional(),
        syncError: z.string().optional(),
        retries: z.number().optional(),
        syncedAt: z.string().optional(),
      }),
    )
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
    if (
      script.root &&
      (script.root !== result.target.root || script.sheet !== result.target.sheet)
    ) {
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
  const rows: ProductRow[] = []
  for (;;) {
    const { data, error } = await db
      .from('products')
      .select('id,slug,title,status,created_at')
      .like('slug', 'catalog-%')
      .order('id')
      .range(rows.length, rows.length + 499)
    if (error) throw error
    rows.push(...(data as ProductRow[]))
    if (data.length < 500) return rows
  }
}

async function fetchPipeline(limit = 300) {
  const db = await createAdminClient()
  return readPipelineRows(db, limit)
}

export async function loadPipelineSnapshot(userId: string): Promise<Snapshot> {
  const [google, products, pipeline] = await Promise.allSettled([
    fetchSheetsSnapshot(userId),
    fetchImportedProducts(),
    fetchPipeline(),
  ])

  const snapshot: Snapshot = {
    uploads: null,
    catalog: null,
    products: null,
    pipeline: [],
    tableReady: false,
    checkedAt: Date.now(),
    warnings: [],
  }

  if (google.status === 'fulfilled') {
    const { uploads, catalog, target, catalogError } = google.value
    snapshot.uploads = uploads
    snapshot.sheet = target.sheet
    snapshot.catalog = catalog
    if (!catalog) {
      snapshot.warnings.push(
        catalogError
          ? 'Catalog unavailable. Check the private Products tab and its headers.'
          : 'Catalog rows are not connected. Imported products still appear from the database.',
      )
    }
  } else {
    const reason = google.reason
    const detail =
      reason instanceof ScriptError
        ? reason.message
        : reason instanceof Error &&
            ['Configuration', 'Wrong sheet'].includes(reason.message)
          ? reason.message === 'Wrong sheet'
            ? 'ACS_UPLOAD_FOLDER_ID / ACS_UPLOAD_SHEET_ID in Vercel do not match the Apps Script IDs.'
            : 'Check ACS_SCRIPT_URL and ACS_SCRIPT_SECRET in Vercel.'
          : reason instanceof z.ZodError
            ? 'Apps Script tracking response format did not match expected fields.'
            : ''
    snapshot.warnings.push(
      detail
        ? `Shared sheet status unavailable: ${detail} Showing database & pipeline statuses.`
        : 'Shared sheet status unavailable. Showing database & pipeline statuses.',
    )
  }

  if (products.status === 'fulfilled') {
    snapshot.products = products.value
  } else {
    snapshot.warnings.push('Database unavailable. Draft and store statuses cannot be verified.')
  }

  if (pipeline.status === 'fulfilled') {
    snapshot.pipeline = pipeline.value.rows
    snapshot.tableReady = pipeline.value.tableReady
  }

  return snapshot
}
