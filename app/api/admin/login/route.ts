import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { configured, isAllowedAdmin } from '@/lib/auth'

export async function POST(request: Request) {
  if (!configured()) {
    return NextResponse.json({ error: 'Set up Supabase and ADMIN_EMAIL before signing in.' }, { status: 503 })
  }
  const denied = () => NextResponse.json({ error: 'Invalid admin credentials' }, { status: 401 })
  const body = await request.json().catch(() => null)
  if (typeof body?.email !== 'string' || typeof body.password !== 'string' ||
    !isAllowedAdmin(body.email)) return denied()
  const supabase = await createClient()
  const { data, error } = await supabase.auth.signInWithPassword({
    email: body.email.trim(), password: body.password,
  })
  if (error) return denied()
  if (!isAllowedAdmin(data.user?.email)) {
    await supabase.auth.signOut({ scope: 'local' })
    return denied()
  }
  return NextResponse.json({ success: true })
}
