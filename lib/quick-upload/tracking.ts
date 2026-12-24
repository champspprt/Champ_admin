import type { ProductStatus } from '@/types'
import type { QueueItem } from './queue'

export type UploadRow = { code: string; status: string; photos: number; voice: boolean }
export type CatalogRow = {
  code: string
  title: string
  cover: boolean
  syncStatus?: string
  syncError?: string
  retries?: number
  syncedAt?: string
}
export type ProductRow = {
  id: string
  slug: string
  title: string
  status: ProductStatus
  created_at: string
}
export type PipelineRow = {
  code: string
  stage: string
  source_device?: string | null
  photo_count?: number | null
  has_voice?: boolean | null
  title?: string | null
  drive_folder_url?: string | null
  catalog_sync_status?: string | null
  last_error?: string | null
  retry_count?: number | null
  product_id?: string | null
  uploaded_at?: string | null
  gemini_started_at?: string | null
  catalog_added_at?: string | null
  db_imported_at?: string | null
  created_at?: string | null
  updated_at?: string | null
}
export type Snapshot = {
  uploads: UploadRow[] | null
  catalog: CatalogRow[] | null
  products: ProductRow[] | null
  pipeline?: PipelineRow[] | null
  sheet?: string
  tableReady?: boolean
  checkedAt?: number
  warnings: string[]
}

export const stages = {
  queued: 'On device',
  uploading: 'Uploading',
  uploaded: 'Uploaded',
  new: 'Awaiting Gemini',
  processing: 'Gemini processing',
  reviewed: 'Reviewed',
  catalog: 'In catalog',
  catalog_pending: 'Sheet · Pending',
  catalog_ready: 'Sheet · Ready',
  catalog_syncing: 'Syncing to DB',
  draft: 'Draft',
  available: 'Available',
  reserved: 'Reserved',
  sold: 'Sold',
  archived: 'Archived',
  issue: 'Needs attention',
} as const

export type StageKey = keyof typeof stages

type Entry = {
  code: string
  created: number
  updatedAt: number
  local?: QueueItem
  upload?: UploadRow
  catalog?: CatalogRow
  product?: ProductRow
  pipeline?: PipelineRow
  issue?: string
  stuckHint?: string
  sourceDevice?: string
  folderUrl?: string
}

const TEN_MIN = 10 * 60 * 1000
const TWENTY_MIN = 20 * 60 * 1000
const TWO_HOURS = 2 * 60 * 60 * 1000
const ONE_DAY = 24 * 60 * 60 * 1000

function parseTime(value?: string | null): number {
  if (!value) return 0
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : 0
}

function stageOf(row: Entry): StageKey {
  if (row.issue) return 'issue'
  if (row.product) return row.product.status
  if (row.catalog) {
    const sync = row.catalog.syncStatus?.trim().toUpperCase()
    if (sync === 'PENDING') return 'catalog_pending'
    if (sync === 'READY') return 'catalog_ready'
    if (sync === 'SYNCING') return 'catalog_syncing'
    if (sync === 'ERROR' || sync === 'FAILED') return 'issue'
    return 'catalog'
  }
  const status = row.upload?.status.toUpperCase()
  if (status === 'PROCESSING') return 'processing'
  if (status === 'PROCESSED' || status === 'REVIEWED' || status === 'READY') return 'reviewed'
  if (status === 'NEW') return 'new'
  if (row.local?.saved || row.upload) return 'uploaded'
  if (row.pipeline) {
    const ps = row.pipeline.stage
    if (ps === 'uploading') return 'uploading'
    if (ps === 'uploaded') return 'uploaded'
    if (ps === 'catalog_syncing') return 'catalog_syncing'
    if (ps === 'issue') return 'issue'
  }
  return 'queued'
}

// Catalog imports use catalog-<lowercase Product ID>. Never infer matches from a
// title, image, row number, or price. A saved receipt alone cannot prove review.
export function track(data: Snapshot, jobs: QueueItem[]) {
  const rows = new Map<string, Entry>()
  const entry = (id: string) => {
    const code = id.trim().toUpperCase()
    const stamp = /^ACS-([A-Z0-9]+)-[A-F0-9]{6}$/.exec(code)
    const row: Entry = rows.get(code) || {
      code,
      created: stamp ? parseInt(stamp[1], 36) : 0,
      updatedAt: 0,
    }
    rows.set(code, row)
    return row
  }

  for (const job of jobs) {
    const row = entry(job.code)
    row.local = job
    row.created = job.created
    row.updatedAt = Math.max(row.updatedAt, job.created)
    if (job.saved?.folder) row.folderUrl = job.saved.folder
    if (job.error && !job.saved) row.issue = job.error
    if (data.sheet && job.target && data.sheet !== job.target.sheet)
      row.issue = 'This device used a different spreadsheet. Check the destination.'
  }

  for (const record of data.pipeline || []) {
    const row = entry(record.code)
    row.pipeline = record
    if (record.source_device) row.sourceDevice = record.source_device
    if (record.drive_folder_url) row.folderUrl ||= record.drive_folder_url
    const ts = parseTime(record.updated_at) || parseTime(record.created_at)
    if (ts) row.updatedAt = Math.max(row.updatedAt, ts)
    if (!row.created) row.created = parseTime(record.uploaded_at) || parseTime(record.created_at)
    if (record.stage === 'issue' && record.last_error && !row.product) {
      row.issue ||= record.last_error
    }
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
    const sync = item.syncStatus?.trim().toUpperCase()
    if (sync === 'ERROR' || sync === 'FAILED') {
      row.issue ||= item.syncError || 'Catalog sync failed. Check columns L–O.'
    }
    row.catalog = item
  }

  for (const product of data.products || []) {
    const row = entry(product.slug.slice('catalog-'.length))
    row.product = product
    const pTime = parseTime(product.created_at)
    if (!row.created && pTime) row.created = pTime
    if (pTime) row.updatedAt = Math.max(row.updatedAt, pTime)
  }

  const now = data.checkedAt ?? Date.now()

  return Array.from(rows.values())
    .map((row) => {
      if (!row.product && row.catalog && !row.catalog.cover)
        row.issue ||= 'Waiting for an edited cover in the catalog.'
      if (data.uploads && row.local?.saved && !row.upload)
        row.issue ||= 'Saved on this device, but the Sheet row is missing.'

      const stage = stageOf(row)
      const refTime = row.updatedAt || row.created
      const age = refTime > 0 ? Math.max(0, now - refTime) : 0

      if (data.checkedAt && refTime > 0 && !row.product) {
        if (stage === 'uploading' && age > TEN_MIN) {
          row.issue ||= `Upload stuck for ${Math.round(age / 60000)}m — check ${row.sourceDevice || 'source device'}.`
        } else if (stage === 'new' && age > ONE_DAY) {
          row.stuckHint = `Waiting for Gemini (${Math.round(age / 3600000)}h)`
        } else if (stage === 'processing' && age > TWO_HOURS) {
          row.stuckHint = `In Gemini > ${Math.round(age / 3600000)}h — verify run`
        } else if (stage === 'catalog_ready' && age > TWENTY_MIN) {
          row.stuckHint = `Ready > ${Math.round(age / 60000)}m — check 5-min sync trigger`
        }
      }

      return { ...row, stage: stageOf(row) }
    })
    .sort((a, b) => b.created - a.created)
}
