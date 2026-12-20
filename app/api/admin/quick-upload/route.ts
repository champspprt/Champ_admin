import { createHmac } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isAdminAuthenticated } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { open, seal } from '@/lib/quick-upload/session'
import { chunkSize, formats, uploadName } from '@/lib/quick-upload/script'

export const maxDuration = 60
const reply = (data: object, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const fail = (error: string, status = 400) => reply({ error }, status)
const id = z.string().regex(/^[\w-]{1,200}$/)
const file = z.object({
  size: z
    .number()
    .int()
    .min(1)
    .max(30 * 1024 * 1024),
  type: z.string().refine((value) => Object.hasOwn(formats, value)),
})
const input = z.union([
  z.object({ action: z.literal('status') }),
  z.object({
    action: z.enum(['begin', 'finish']),
    code: z.string().regex(/^ACS-[A-Z0-9]{1,16}-[A-F0-9]{6}$/),
    root: id,
    sheet: id,
    files: z
      .array(file)
      .min(1)
      .max(13)
      .refine((files) =>
        files.every((f, i) =>
          f.type.startsWith('image/') ? i < 12 : i > 0 && i === files.length - 1,
        ),
      ),
  }),
])
const driveUrl = z.string().refine((value) => {
  try {
    const u = new URL(value)
    return (
      u.origin === 'https://www.googleapis.com' &&
      u.pathname === '/upload/drive/v3/files' &&
      !!u.searchParams.get('upload_id')
    )
  } catch {
    return false
  }
})
const grant = file.extend({ url: driveUrl, expires: z.number() })
const googleLink = z.string().startsWith('https://drive.google.com/')
const receipt = z.object({
  folder: googleLink,
  main: googleLink,
  extras: z.array(googleLink),
  audio: z.union([googleLink, z.literal('')]),
})
const errors: Record<string, string> = {
  signature: 'Check that ACS_SCRIPT_SECRET matches Apps Script.',
  destination: 'Check the upload folder and spreadsheet settings.',
  headers: 'Check the five ACS Uploads column names.',
  private: 'The owner must use a private upload folder and spreadsheet.',
  conflict: 'Product ID or file conflict. Check the existing Drive folder and row.',
  busy: 'Another upload is finishing. Retry shortly.',
  missing: 'Drive has not confirmed every file. Retry shortly.',
  drive: 'Could not start the Drive transfer. Check Drive API access.',
  setup: 'Check Apps Script setup and the owner permissions.',
}

async function part(req: NextRequest, header: string, secret: string, binding: string) {
  const { ticket, offset } = z
    .object({ ticket: z.string().max(6000), offset: z.number().int().nonnegative() })
    .parse(JSON.parse(header))
  const raw = open(ticket, secret, binding)
  if (!raw) return fail('Invalid session. Retry this product.')
  const { size, type, url, expires } = grant.parse(JSON.parse(raw))
  if (expires < Date.now() || offset >= size || offset % chunkSize)
    return fail('Expired or invalid upload. Retry this product.')
  const data = await req.arrayBuffer()
  const end = offset + data.byteLength
  if (data.byteLength !== Math.min(chunkSize, size - offset))
    return fail('Incomplete file segment.')
  const res = await fetch(url, {
    method: 'PUT',
    redirect: 'manual',
    body: data,
    cache: 'no-store',
    signal: AbortSignal.timeout(50000),
    headers: {
      'Content-Type': type,
      'Content-Range': 'bytes ' + offset + '-' + (end - 1) + '/' + size,
    },
  })
  if (
    end === size
      ? !res.ok
      : res.status !== 308 || res.headers.get('range') !== 'bytes=0-' + (end - 1)
  )
    return fail('Drive did not confirm this file. Retry the upload.', 502)
  return reply({ ok: true })
}

export async function POST(req: NextRequest) {
  if (
    req.headers.get('origin') !== req.nextUrl.origin ||
    req.headers.get('x-acs-upload') !== '1' ||
    !(await isAdminAuthenticated())
  )
    return fail('Sign in to ACS Admin again.', 403)
  const {
    data: { user },
  } = await (await createClient()).auth.getUser()
  if (!user) return fail('Admin session expired.', 403)
  const url = process.env.ACS_SCRIPT_URL?.trim()
  const secret = process.env.ACS_SCRIPT_SECRET?.trim()
  if (
    !url ||
    !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) ||
    !secret ||
    secret.length < 32
  )
    return fail('Set ACS_SCRIPT_URL and ACS_SCRIPT_SECRET on the admin deployment.', 503)
  const binding = JSON.stringify(['drive-part', req.nextUrl.origin, user.id, url])
  try {
    const header = req.headers.get('x-acs-part')
    if (header) return await part(req, header, secret, binding)
    const data = input.parse(await req.json())
    const sent =
      data.action === 'status'
        ? data
        : { ...data, files: data.files.map((f, i) => ({ ...f, name: uploadName(f.type, i) })) }
    const payload = JSON.stringify({ ...sent, time: Date.now() })
    const signature = createHmac('sha256', secret).update(payload).digest('base64')
    const options = {
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(50000),
    } as const
    let res = await fetch(url, {
      ...options,
      method: 'POST',
      body: JSON.stringify({ payload, signature }),
      headers: { 'Content-Type': 'application/json' },
    })
    if (res.status === 302 || res.status === 303) {
      const location = new URL(res.headers.get('location') || '')
      if (location.origin !== 'https://script.googleusercontent.com')
        return fail('Check Apps Script web app access and the /exec URL.', 502)
      res = await fetch(location, options)
    }
    if (!res.ok) return fail('Apps Script is unavailable. Check deployment permissions.', 502)
    const result = await res.json()
    if (result.error) return fail(errors[result.error] || errors.setup, 502)
    const root = process.env.ACS_UPLOAD_FOLDER_ID?.trim()
    const sheet = process.env.ACS_UPLOAD_SHEET_ID?.trim()
    const target =
      data.action === 'status'
        ? z.object({ root: id, sheet: id, account: z.string().min(1) }).parse(result.target)
        : data
    if ((root && root !== target.root) || (sheet && sheet !== target.sheet))
      return fail(errors.destination, 409)
    if (data.action === 'status') return reply({ target })
    if (result.saved) return reply({ saved: receipt.parse(result.saved) })
    if (data.action !== 'begin') return fail(errors.missing, 502)
    const sessions = z.array(driveUrl.nullable()).length(data.files.length).parse(result.sessions)
    return reply({
      tickets: sessions.map(
        (url, i) =>
          url &&
          seal(
            JSON.stringify({
              ...data.files[i],
              url,
              expires: Date.now() + 3600000,
            }),
            secret,
            binding,
          ),
      ),
    })
  } catch (error) {
    if (error instanceof z.ZodError)
      return fail('Check media types, sizes and the Apps Script response.')
    return fail('Could not reach Google. Check the script deployment and retry.', 502)
  }
}
