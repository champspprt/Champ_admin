import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAdminUser } from '@/lib/auth'
import { open, seal } from '@/lib/quick-upload/session'
import { chunkSize } from '@/lib/quick-upload/relay'
import {
  SheetConfirmationError,
  beginBatch,
  finishBatch,
  formats,
  reserveIds,
  uploadName,
} from '@/lib/quick-upload/google'
import { callScript, scriptConfig, ScriptError } from '@/lib/quick-upload/script'
import { uploadConfig } from '@/lib/quick-upload/config'
import { ownerStore, SetupError } from '@/lib/quick-upload/owner'
import { detectDeviceLabel, recordPipelineEvent } from '@/lib/quick-upload/pipeline'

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

type Upload = Extract<z.infer<typeof input>, { files: unknown }>

function issueTickets(data: Upload, sessions: (string | null)[], secret: string, binding: string) {
  return reply({
    tickets: sessions.map((url, i) =>
      url && seal(JSON.stringify(grant.parse({ ...data.files[i], url })), secret, binding, 3600),
    ),
  })
}

const targetSchema = z.object({ root: id, sheet: id, account: z.string().min(1) })

async function scriptUpload(
  req: NextRequest, userId: string, header: string | null, data: z.infer<typeof input> | null,
  config: { url: string; secret: string; root?: string; sheet?: string },
) {
  const { secret, url, root, sheet } = config
  const binding = JSON.stringify(['script-part', req.nextUrl.origin, userId, url, root, sheet])
  if (!data) return part(req, header!, secret, binding)
  const mismatch = (dest: { root: string; sheet: string }) =>
    root && (dest.root !== root || dest.sheet !== sheet)
  if (data.action === 'status') {
    const { target } = z.object({ target: targetSchema }).parse(await callScript(url, secret, data))
    if (mismatch(target)) return fail('Check the original upload folder and spreadsheet IDs.', 503)
    return reply({ target })
  }
  if (!('files' in data)) return fail('Uploads use Apps Script. Reload Quick Upload.', 409)
  if (mismatch(data)) return fail('This product belongs to a different upload destination.', 409)
  const count = data.files.length + 1
  if (data.action === 'reserve') {
    const result = await callScript(url, secret, data)
    const parsed = z.object({ ids: z.array(id).length(count) }).parse(result)
    await recordPipelineEvent({
      code: data.code,
      stage: 'uploading',
      source_device: detectDeviceLabel(req.headers.get('user-agent')),
      photo_count: data.files.filter((f) => f.type.startsWith('image/')).length,
      has_voice: data.files.some((f) => f.type.startsWith('audio/')),
      drive_folder_url: 'https://drive.google.com/drive/folders/' + parsed.ids[0],
    })
    return reply(parsed)
  }
  const ids = data.ids
  if (!ids || ids.length !== count || new Set(ids).size !== count)
    return fail('Check the reserved Drive IDs.')
  const result = await callScript(url, secret, {
    ...data, files: data.files.map((f, i) => ({ ...f, name: uploadName(f.type, i) })),
  })
  if (data.action === 'begin') {
    const { sessions } = z.object({
      sessions: z.array(driveUrl.nullable()).length(data.files.length),
    }).parse(result)
    return issueTickets(data, sessions, secret, binding)
  }
  // Require confirmation for the exact reserved files, in order, before dropping local media.
  const links = ids.slice(1).map(key => 'https://drive.google.com/file/d/' + key + '/view')
  const audio = data.files.at(-1)?.type.startsWith('audio/') ? links.pop()! : ''
  const [main, ...extras] = links
  const folder = 'https://drive.google.com/drive/folders/' + ids[0]
  const { saved } = z.object({ saved: z.object({
    main: z.literal(main), folder: z.literal(folder), audio: z.literal(audio),
    extras: z.array(z.string()).length(extras.length).refine(a => a.every((v, i) => v === extras[i])),
  }) }).parse(result)
  await recordPipelineEvent({
    code: data.code,
    stage: 'uploaded',
    source_device: detectDeviceLabel(req.headers.get('user-agent')),
    photo_count: 1 + extras.length,
    has_voice: Boolean(audio),
    drive_folder_url: saved.folder,
    uploaded_at: new Date().toISOString(),
    last_error: null,
  })
  return reply({ saved })
}

export async function POST(req: NextRequest) {
  if (req.headers.get('origin') !== req.nextUrl.origin || req.headers.get('x-acs-upload') !== '1')
    return fail('Sign in to ACS Admin again.', 403)
  const user = await getAdminUser()
  if (!user) return fail('Admin session expired.', 403)
  const script = scriptConfig(process.env)
  try {
    const header = req.headers.get('x-acs-part')
    const data = header ? null : input.parse(await req.json())
    if (script) {
      if (script.issue) return fail(script.issue, 503)
      return await scriptUpload(req, user.id, header, data, script)
    }
    const { owner, issue } = uploadConfig(process.env)
    if (!owner || issue) return fail(issue || 'Owner setup is incomplete.', 503)
    const store = await ownerStore(req.nextUrl.origin, user.id)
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
    if (data.action === 'reserve') {
      const ids = await reserveIds(token, data.files.length + 1)
      await recordPipelineEvent({
        code: data.code,
        stage: 'uploading',
        source_device: detectDeviceLabel(req.headers.get('user-agent')),
        photo_count: data.files.filter((f) => f.type.startsWith('image/')).length,
        has_voice: data.files.some((f) => f.type.startsWith('audio/')),
        drive_folder_url: 'https://drive.google.com/drive/folders/' + ids[0],
      })
      return reply({ ids })
    }
    const ids = data.ids
    if (!ids || ids.length !== data.files.length + 1 || new Set(ids).size !== ids.length)
      return fail('Check the reserved Drive IDs.')
    if (data.action === 'finish') {
      const saved = await finishBatch(token, target, { ...data, ids })
      await recordPipelineEvent({
        code: data.code,
        stage: 'uploaded',
        source_device: detectDeviceLabel(req.headers.get('user-agent')),
        photo_count: 1 + saved.extras.length,
        has_voice: Boolean(saved.audio),
        drive_folder_url: saved.folder,
        uploaded_at: new Date().toISOString(),
        last_error: null,
      })
      return reply({ saved })
    }
    const sessions = await beginBatch(token, target, { ...data, ids })
    return issueTickets(data, sessions, store.secret, binding)
  } catch (error) {
    if (error instanceof ScriptError) return reply({ error: error.message, retryable: error.retryable }, 502)
    if (error instanceof SheetConfirmationError) return fail(error.message, 502)
    if (error instanceof SetupError) return fail(error.message, 503)
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return fail('Check upload details, media types and sizes.')
    return fail(
      script ? 'Check the Apps Script deployment and retry the upload.'
        : 'Google could not confirm the upload. Check the original files and row, then retry.',
      502,
    )
  }
}
