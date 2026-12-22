import type { ProductStatus } from '@/types'
import type { QueueItem } from './queue'

export type UploadRow = { code: string; status: string; photos: number; voice: boolean }
export type CatalogRow = { code: string; title: string; cover: boolean }
export type ProductRow = { id: string; slug: string; title: string; status: ProductStatus; created_at: string }
export type Snapshot = {
  uploads: UploadRow[] | null
  catalog: CatalogRow[] | null
  products: ProductRow[] | null
  sheet?: string
  warnings: string[]
}
export const stages = {
  queued: 'On device', uploaded: 'Uploaded', new: 'Awaiting Gemini', processing: 'Gemini processing', reviewed: 'Reviewed',
  catalog: 'In catalog', draft: 'Draft', available: 'Available', reserved: 'Reserved',
  sold: 'Sold', archived: 'Archived', issue: 'Needs attention',
}
type Entry = {
  code: string
  created: number
  local?: QueueItem
  upload?: UploadRow
  catalog?: CatalogRow
  product?: ProductRow
  issue?: string
}

function stageOf(row: Entry): keyof typeof stages {
  if (row.issue) return 'issue'
  if (row.product) return row.product.status
  if (row.catalog) return 'catalog'
  const status = row.upload?.status.toUpperCase()
  if (status === 'PROCESSING') return 'processing'
  if (status === 'PROCESSED' || status === 'REVIEWED' || status === 'READY') return 'reviewed'
  if (status === 'NEW') return 'new'
  return row.local?.saved || row.upload ? 'uploaded' : 'queued'
}

// Catalog imports use catalog-<lowercase Product ID>. Never infer matches from a
// title, image, row number, or price. A saved receipt alone cannot prove review.
export function track(data: Snapshot, jobs: QueueItem[]) {
  const rows = new Map<string, Entry>()
  const entry = (id: string) => {
    const code = id.trim().toUpperCase()
    const stamp = /^ACS-([A-Z0-9]+)-[A-F0-9]{6}$/.exec(code)
    const row: Entry = rows.get(code) || { code, created: stamp ? parseInt(stamp[1], 36) : 0 }
    rows.set(code, row)
    return row
  }
  for (const job of jobs) {
    const row = entry(job.code)
    row.local = job
    row.created = job.created
    if (job.error && !job.saved) row.issue = job.error
    if (data.sheet && job.target && data.sheet !== job.target.sheet)
      row.issue = 'This device used a different spreadsheet. Check the destination.'
  }
  for (const upload of data.uploads || []) {
    const row = entry(upload.code)
    if (row.upload) row.issue = 'Duplicate ID in ACS Uploads.'
    else if (!upload.photos || !upload.status || /^(ERROR|FAILED|BLOCKED)/i.test(upload.status))
      row.issue = 'Check this row in ACS Uploads.'
    row.upload = upload
  }
  for (const item of data.catalog || []) {
    const row = entry(item.code)
    if (row.catalog) row.issue = 'Duplicate catalog ID.'
    row.catalog = item
  }
  for (const product of data.products || []) {
    const row = entry(product.slug.slice('catalog-'.length))
    row.product = product
    if (!row.created) row.created = Date.parse(product.created_at)
  }
  return Array.from(rows.values()).map(row => {
    if (!row.product && row.catalog && !row.catalog.cover)
      row.issue ||= 'Waiting for an edited cover in the catalog.'
    if (data.uploads && row.local?.saved && !row.upload)
      row.issue ||= 'Saved on this device, but the Sheet row is missing.'
    return { ...row, stage: stageOf(row) }
  }).sort((a, b) => b.created - a.created)
}
