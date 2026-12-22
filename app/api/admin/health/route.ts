import { NextResponse } from 'next/server'
import { list } from '@vercel/blob'
import { getAdminUser } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/server'
import { callScript, scriptConfig } from '@/lib/quick-upload/script'
import { storefront } from '@/lib/storefront'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export type CheckStatus = 'ok' | 'warn' | 'error'

export interface HealthCheck {
  id: string
  name: string
  status: CheckStatus
  latencyMs: number | null
  summary: string
  detail?: string
  href?: string
}

export interface EnvCheck {
  name: string
  required: boolean
  present: boolean
}

async function timed<T>(fn: () => Promise<T>): Promise<{ value?: T; error?: unknown; ms: number }> {
  const start = Date.now()
  try {
    const value = await fn()
    return { value, ms: Date.now() - start }
  } catch (error) {
    return { error, ms: Date.now() - start }
  }
}

export async function GET() {
  const user = await getAdminUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const hasSupabaseUrl = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL)
  const hasSupabaseAnon = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  )
  const hasServiceKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)
  const hasAdminEmail = Boolean(process.env.ADMIN_EMAIL?.trim())
  const hasBlobToken = Boolean(process.env.BLOB_READ_WRITE_TOKEN)
  const script = scriptConfig(process.env)
  const hasGoogleOAuth = Boolean(process.env.GOOGLE_CLIENT_ID)
  const hasCatalogSecret = Boolean(process.env.CATALOG_SYNC_SECRET)

  const envChecks: EnvCheck[] = [
    { name: 'NEXT_PUBLIC_SUPABASE_URL', required: true, present: hasSupabaseUrl },
    { name: 'NEXT_PUBLIC_SUPABASE_ANON_KEY', required: true, present: hasSupabaseAnon },
    { name: 'SUPABASE_SERVICE_ROLE_KEY', required: true, present: hasServiceKey },
    { name: 'ADMIN_EMAIL', required: true, present: hasAdminEmail },
    { name: 'BLOB_READ_WRITE_TOKEN', required: true, present: hasBlobToken },
    { name: 'Google Upload (Apps Script or OAuth)', required: false, present: Boolean(script) || hasGoogleOAuth },
    { name: 'CATALOG_SYNC_SECRET', required: false, present: hasCatalogSecret },
  ]

  const [dbCheck, storageCheck, blobCheck, syncCheck, siteCheck] = await Promise.all([
    // 1. Supabase Database
    timed(async () => {
      if (!hasSupabaseUrl) throw new Error('SUPABASE URL is not configured')
      const db = await createAdminClient()
      const { error } = await db.from('products').select('id').limit(1)
      if (error) throw new Error(error.message)
      return true
    }),

    // 2. Supabase Storage RPC
    timed(async () => {
      if (!hasSupabaseUrl) throw new Error('SUPABASE URL is not configured')
      const db = await createAdminClient()
      const { data, error } = await db.rpc('get_storage_usage')
      if (error) throw new Error(error.message)
      return Array.isArray(data) ? data.length : 0
    }),

    // 3. Vercel Blob
    timed(async () => {
      if (!hasBlobToken) return null
      const page = await list({ limit: 1 })
      return page.blobs.length
    }),

    // 4. Google Upload / Apps Script Sync
    timed(async () => {
      if (!script) return { mode: hasGoogleOAuth ? 'oauth' : 'unconfigured' }
      if (script.issue) throw new Error(script.issue)
      await callScript(script.url, script.secret, { action: 'tracking' })
      return { mode: 'script' }
    }),

    // 5. Public Storefront reachability
    timed(async () => {
      const target = (storefront || '').trim()
      if (!target || !target.startsWith('http')) return null
      const res = await fetch(target, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(5000),
      })
      return res.status
    }),
  ])

  const checks: HealthCheck[] = [
    {
      id: 'database',
      name: 'Supabase Database',
      status: dbCheck.error ? 'error' : 'ok',
      latencyMs: dbCheck.ms,
      summary: dbCheck.error ? 'Connection failed' : 'Connected',
      detail: dbCheck.error
        ? dbCheck.error instanceof Error
          ? dbCheck.error.message
          : 'Query failed'
        : 'Products table reachable',
      href: '/admin/products',
    },
    {
      id: 'supabase-storage',
      name: 'Supabase Storage',
      status: storageCheck.error ? 'warn' : 'ok',
      latencyMs: storageCheck.ms,
      summary: storageCheck.error
        ? 'Check RPC'
        : `${storageCheck.value ?? 0} ${storageCheck.value === 1 ? 'bucket' : 'buckets'} active`,
      detail: storageCheck.error
        ? storageCheck.error instanceof Error
          ? storageCheck.error.message
          : 'Storage check failed'
        : 'Storage usage RPC responding',
      href: '/admin/storage',
    },
    {
      id: 'vercel-blob',
      name: 'Vercel Blob',
      status: !hasBlobToken ? 'warn' : blobCheck.error ? 'error' : 'ok',
      latencyMs: hasBlobToken ? blobCheck.ms : null,
      summary: !hasBlobToken
        ? 'Not configured'
        : blobCheck.error
          ? 'Unreachable'
          : 'Connected',
      detail: !hasBlobToken
        ? 'Set BLOB_READ_WRITE_TOKEN to enable private catalog media'
        : blobCheck.error
          ? blobCheck.error instanceof Error
            ? blobCheck.error.message
            : 'Blob list failed'
          : 'Private image store reachable',
      href: '/admin/storage',
    },
    {
      id: 'google-sync',
      name: 'Google Upload Sync',
      status: syncCheck.error
        ? 'error'
        : syncCheck.value?.mode === 'unconfigured'
          ? 'warn'
          : 'ok',
      latencyMs: syncCheck.value?.mode === 'script' ? syncCheck.ms : null,
      summary: syncCheck.error
        ? 'Sync error'
        : syncCheck.value?.mode === 'script'
          ? 'Apps Script OK'
          : syncCheck.value?.mode === 'oauth'
            ? 'OAuth configured'
            : 'Not configured',
      detail: syncCheck.error
        ? syncCheck.error instanceof Error
          ? syncCheck.error.message
          : 'Tracking ping failed'
        : syncCheck.value?.mode === 'script'
          ? 'Upload & tracking relay reachable'
          : syncCheck.value?.mode === 'oauth'
            ? 'Connect owner account from Quick upload'
            : 'Configure Apps Script or Google OAuth',
      href: '/admin/tracking',
    },
    {
      id: 'storefront',
      name: 'Customer Storefront',
      status:
        siteCheck.error || (typeof siteCheck.value === 'number' && siteCheck.value >= 500)
          ? 'error'
          : siteCheck.value === null
            ? 'warn'
            : typeof siteCheck.value === 'number' && siteCheck.value >= 400
              ? 'warn'
              : 'ok',
      latencyMs: siteCheck.value !== null ? siteCheck.ms : null,
      summary:
        siteCheck.value === null
          ? 'URL not set'
          : siteCheck.error
            ? 'Unreachable'
            : `HTTP ${siteCheck.value}`,
      detail: storefront || 'Set NEXT_PUBLIC_STORE_URL',
    },
    {
      id: 'auth-env',
      name: 'Admin Auth & Env',
      status: envChecks.filter((e) => e.required && !e.present).length > 0 ? 'error' : 'ok',
      latencyMs: null,
      summary: `${envChecks.filter((e) => e.present).length} / ${envChecks.length} set`,
      detail:
        envChecks.filter((e) => e.required && !e.present).length > 0
          ? 'Missing required environment variable(s)'
          : 'All required environment variables present',
    },
  ]

  const errorCount = checks.filter((c) => c.status === 'error').length
  const warnCount = checks.filter((c) => c.status === 'warn').length

  return NextResponse.json({
    overall: errorCount > 0 ? 'error' : warnCount > 0 ? 'warn' : 'ok',
    errorCount,
    warnCount,
    checks,
    envChecks,
    checkedAt: Date.now(),
  })
}
