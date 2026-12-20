import { createServerClient } from '@supabase/ssr'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'

export async function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) throw new Error('Supabase configuration missing')
  const jar = await cookies()
  return createServerClient(url, key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values) {
        try {
          values.forEach(({ name, value, options }) => jar.set(name, value, options))
        } catch {
          // Server components cannot write cookies. The proxy refreshes them.
        }
      },
    },
  })
}

export async function createAdminClient() {
  const { isAdminAuthenticated } = await import('@/lib/auth')
  if (!await isAdminAuthenticated()) throw new Error('Unauthorized')
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return createClient()
  return createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}
