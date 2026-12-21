import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'

export function isAllowedAdmin(email?: string) {
  if (!email?.trim()) return false
  return (process.env.ADMIN_EMAIL ?? '').split(',')
    .some(allowed => allowed.trim().toLowerCase() === email.trim().toLowerCase())
}

export function configured() {
  return !!(process.env.NEXT_PUBLIC_SUPABASE_URL &&
    (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) &&
    process.env.ADMIN_EMAIL?.trim())
}

export const getAdminUser = cache(async () => {
  if (!configured()) return null
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  return !error && user && isAllowedAdmin(user.email) ? user : null
})

export async function isAdminAuthenticated() {
  return !!(await getAdminUser())
}
