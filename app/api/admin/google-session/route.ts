import { NextRequest, NextResponse } from 'next/server'
import { uploadConfig } from '@/lib/quick-upload/config'
import { isAdminAuthenticated } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { googleCookie, lifetime, open, seal } from '@/lib/quick-upload/session'

const reply = (data: object, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })

export async function POST(req: NextRequest) {
  const origin = req.nextUrl.origin
  if (
    req.headers.get('origin') !== origin ||
    req.headers.get('x-acs-upload') !== '1' ||
    !(await isAdminAuthenticated())
  )
    return reply({ error: 'Sign in to Admin again.' }, 403)
  const {
    data: { user },
  } = await (await createClient()).auth.getUser()
  if (!user) return reply({ error: 'Admin session expired.' }, 403)
  const { action, code } = await req.json()
  const clear = () => {
    const res = reply({ token: null })
    res.cookies.delete(googleCookie)
    return res
  }
  if (action === 'disconnect') return clear()
  if (uploadConfig(process.env).owner) return reply({ error: 'Use owner uploads.' }, 403)
  const client_id = process.env.GOOGLE_CLIENT_ID
  const client_secret = process.env.GOOGLE_CLIENT_SECRET
  if (!client_id || !client_secret) return reply({ error: 'Configure the Google web client.' }, 503)
  const binding = JSON.stringify([user.id, origin, client_id])
  const body = new URLSearchParams({ client_id, client_secret })
  if (action === 'connect' && typeof code === 'string' && code) {
    body.set('grant_type', 'authorization_code')
    body.set('code', code)
    body.set('redirect_uri', origin)
  } else if (action === 'resume') {
    const saved = req.cookies.get(googleCookie)?.value
    if (!saved) return reply({ token: null })
    const refresh = open(saved, client_secret, binding)
    if (!refresh) return reply({ token: null })
    body.set('grant_type', 'refresh_token')
    body.set('refresh_token', refresh)
  } else return reply({ error: 'Invalid request.' }, 400)
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  })
  const grant = await response.json()
  if (action === 'resume' && grant.error === 'invalid_grant') return clear()
  if (!response.ok || !grant.access_token)
    return reply({ error: 'Google connection failed. Check OAuth settings and try again.' }, 502)
  if (action === 'connect' && !grant.refresh_token)
    return reply({ error: 'Google did not grant offline access. Reconnect and allow access.' }, 400)
  const res = reply({ token: grant.access_token })
  if (grant.refresh_token)
    res.cookies.set(googleCookie, seal(grant.refresh_token, client_secret, binding), {
      httpOnly: true,
      secure: req.nextUrl.protocol === 'https:',
      sameSite: 'strict',
      path: '/',
      maxAge: lifetime,
    })
  return res
}
