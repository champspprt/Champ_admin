import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@supabase/supabase-js'
import type { PipelineRow } from './tracking'

export interface PipelinePatch {
  code: string
  stage?: string
  source_device?: string | null
  photo_count?: number
  has_voice?: boolean
  title?: string | null
  drive_folder_url?: string | null
  catalog_sync_status?: string | null
  last_error?: string | null
  retry_count?: number
  product_id?: string | null
  uploaded_at?: string | null
  gemini_started_at?: string | null
  catalog_added_at?: string | null
  db_imported_at?: string | null
}

/**
 * Derive a short, human-readable device label from User-Agent (e.g. "iPhone", "Android", "Mac").
 */
export function detectDeviceLabel(userAgent?: string | null): string {
  const ua = (userAgent || '').toLowerCase()
  if (!ua) return 'Unknown device'
  if (/iphone/.test(ua)) return 'iPhone'
  if (/ipad/.test(ua)) return 'iPad'
  if (/android/.test(ua)) return /mobile/.test(ua) ? 'Android phone' : 'Android tablet'
  if (/macintosh|mac os x/.test(ua)) return 'Mac'
  if (/windows/.test(ua)) return 'Windows PC'
  if (/linux/.test(ua)) return 'Linux PC'
  return 'Web browser'
}

export function normalizePipelineCode(raw: string): string {
  const trimmed = raw.trim().toUpperCase()
  return trimmed.startsWith('CATALOG-') ? trimmed.slice('CATALOG-'.length) : trimmed
}

function getServiceClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.CATALOG_SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const code = 'code' in error ? String(error.code) : ''
  const msg = 'message' in error ? String(error.message) : ''
  return code === '42P01' || code === 'PGRST205' || /product_pipeline|admin_notification_state/i.test(msg)
}

/**
 * Best-effort upsert into public.product_pipeline.
 * Never throws or blocks an upload, sync, or product save if the optional SQL table
 * has not been created yet.
 */
export async function recordPipelineEvent(
  patch: PipelinePatch,
  client?: SupabaseClient,
): Promise<void> {
  const code = normalizePipelineCode(patch.code)
  if (!code || !/^[\w-]{1,120}$/.test(code)) return
  const db = client || getServiceClient()
  if (!db) return

  const payload: Record<string, unknown> = {
    code,
    updated_at: new Date().toISOString(),
  }
  if (patch.stage !== undefined) payload.stage = patch.stage
  if (patch.source_device !== undefined) payload.source_device = patch.source_device
  if (patch.photo_count !== undefined) payload.photo_count = patch.photo_count
  if (patch.has_voice !== undefined) payload.has_voice = patch.has_voice
  if (patch.title !== undefined) payload.title = patch.title
  if (patch.drive_folder_url !== undefined) payload.drive_folder_url = patch.drive_folder_url
  if (patch.catalog_sync_status !== undefined) payload.catalog_sync_status = patch.catalog_sync_status
  if (patch.last_error !== undefined) payload.last_error = patch.last_error
  if (patch.retry_count !== undefined) payload.retry_count = patch.retry_count
  if (patch.product_id !== undefined) payload.product_id = patch.product_id
  if (patch.uploaded_at !== undefined) payload.uploaded_at = patch.uploaded_at
  if (patch.gemini_started_at !== undefined) payload.gemini_started_at = patch.gemini_started_at
  if (patch.catalog_added_at !== undefined) payload.catalog_added_at = patch.catalog_added_at
  if (patch.db_imported_at !== undefined) payload.db_imported_at = patch.db_imported_at

  try {
    const { error } = await db
      .from('product_pipeline')
      .upsert(payload, { onConflict: 'code' })
    if (error && !isMissingTableError(error)) {
      console.warn('Pipeline upsert warning:', error.code || error.message)
    }
  } catch (err) {
    if (!isMissingTableError(err)) {
      console.warn('Pipeline upsert skipped')
    }
  }
}

export async function readPipelineRows(
  db: SupabaseClient,
  limit = 300,
): Promise<{ rows: PipelineRow[]; tableReady: boolean }> {
  try {
    const { data, error } = await db
      .from('product_pipeline')
      .select(
        'code,stage,source_device,photo_count,has_voice,title,drive_folder_url,catalog_sync_status,last_error,retry_count,product_id,uploaded_at,gemini_started_at,catalog_added_at,db_imported_at,created_at,updated_at',
      )
      .order('updated_at', { ascending: false })
      .limit(limit)

    if (error) {
      if (isMissingTableError(error)) return { rows: [], tableReady: false }
      throw error
    }
    return { rows: (data ?? []) as PipelineRow[], tableReady: true }
  } catch (err) {
    if (isMissingTableError(err)) return { rows: [], tableReady: false }
    throw err
  }
}

export async function readNotificationSeen(
  db: SupabaseClient,
  userId: string,
): Promise<{ seen: Record<string, string>; tableReady: boolean }> {
  try {
    const { data, error } = await db
      .from('admin_notification_state')
      .select('seen_map')
      .eq('user_id', userId)
      .maybeSingle()

    if (error) {
      if (isMissingTableError(error)) return { seen: {}, tableReady: false }
      return { seen: {}, tableReady: true }
    }
    const raw = data?.seen_map
    const seen =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as Record<string, string>)
        : {}
    return { seen, tableReady: true }
  } catch {
    return { seen: {}, tableReady: false }
  }
}

export async function writeNotificationSeen(
  db: SupabaseClient,
  userId: string,
  seen: Record<string, string>,
): Promise<boolean> {
  try {
    // Cap map size to the most recent 400 keys to stay lightweight forever.
    const entries = Object.entries(seen)
    const trimmed = entries.length > 400 ? Object.fromEntries(entries.slice(-400)) : seen
    const { error } = await db
      .from('admin_notification_state')
      .upsert(
        {
          user_id: userId,
          seen_map: trimmed,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      )
    return !error
  } catch {
    return false
  }
}
