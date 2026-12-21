import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isAdminAuthenticated } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { open, seal } from '@/lib/quick-upload/session'
import { chunkSize } from '@/lib/quick-upload/relay'
import {
  SheetConfirmationError,
  beginBatch,
  finishBatch,
  formats,
  reserveIds,
} from '@/lib/quick-upload/google'
import { uploadConfig } from '@/lib/quick-upload/config'
import { ownerStore, SetupError } from '@/lib/quick-upload/owner'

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
  z.object({ action: z.literal('connect'), code: z.string().min(1).max(4096) }),
  z.object({ action: z.literal('disconnect') }),
  z.object({ action: z.literal('reuse') }),
  z.object({
    action: z.enum(['reserve', 'begin', 'finish']),
    ids: z.array(id).min(2).max(14).optional(),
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
const grant = file.extend({ url: driveUrl })
async function part(req: NextRequest, header: string, secret: string, binding: string) {
  const { ticket, offset } = z
    .object({ ticket: z.string().max(6000), offset: z.number().int().nonnegative() })
    .parse(JSON.parse(header))
  const raw = open(ticket, secret, binding)
  if (!raw) return fail('Invalid session. Retry this product.')
  const { size, type, url } = grant.parse(JSON.parse(raw))
  if (offset >= size || offset % chunkSize)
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
    return fail(
      'Drive did not confirm this ' +
        (type.startsWith('audio/') ? 'voice note' : 'photo') +
        ' (HTTP ' +
        res.status +
        '). Retry the upload.',
      502,
    )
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
  const { owner, issue } = uploadConfig(process.env)
  if (!owner || issue) return fail(issue || 'Owner setup is incomplete.', 503)
  try {
    const store = await ownerStore(req.nextUrl.origin, user.id)
    const header = req.headers.get('x-acs-part')
    const data = header ? null : input.parse(await req.json())
    if (data?.action === 'connect' || data?.action === 'reuse' || data?.action === 'disconnect') {
      if (user.email?.trim().toLowerCase() !== owner) return fail('Owner only.', 403)
      if (data.action === 'reuse') return reply({ target: await store.connect() })
      if (data.action === 'connect') return reply({ target: await store.connect(data.code) })
      await store.disconnect()
      return reply({ ok: true })
    }
    const connection = await store.read()
    const { target, version } = connection
    const binding = JSON.stringify(['drive-part', req.nextUrl.origin, user.id, version])
    if (!data) return await part(req, header!, store.secret, binding)
    if (data.action !== 'status' && (data.root !== target.root || data.sheet !== target.sheet))
      return fail('This product belongs to a different upload destination.', 409)
    const token = await store.access(connection)
    if (data.action === 'status') return reply({ target })
    if (data.action === 'reserve')
      return reply({ ids: await reserveIds(token, data.files.length + 1) })
    const ids = data.ids
    if (!ids || ids.length !== data.files.length + 1 || new Set(ids).size !== ids.length)
      return fail('Check the reserved Drive IDs.')
    if (data.action === 'finish')
      return reply({ saved: await finishBatch(token, target, { ...data, ids }) })
    const sessions = await beginBatch(token, target, { ...data, ids })
    return reply({
      tickets: sessions.map(
        (url, i) =>
          url &&
          seal(JSON.stringify(grant.parse({ ...data.files[i], url })), store.secret, binding, 3600),
      ),
    })
  } catch (error) {
    if (error instanceof SheetConfirmationError) return fail(error.message, 502)
    if (error instanceof SetupError) return fail(error.message, 503)
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return fail('Check upload details, media types and sizes.')
    return fail(
      'Google could not confirm the upload. Check the original files and row, then retry.',
      502,
    )
  }
}
