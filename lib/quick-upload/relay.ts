import type { Destination, Job, Receipt } from './queue'

export class OwnerUnavailable extends Error {}

export const chunkSize = 3 * 1024 * 1024
type Result = {
  ids?: string[]
  target?: Destination
  tickets?: (string | null)[]
  saved?: Receipt
  error?: string
}
async function send(data: object, bytes?: Blob) {
  return fetch('/api/admin/quick-upload', {
    method: 'POST',
    cache: 'no-store',
    signal: AbortSignal.timeout(65000),
    headers: {
      'X-ACS-Upload': '1',
      'Content-Type': bytes ? 'application/octet-stream' : 'application/json',
      ...(bytes ? { 'X-ACS-Part': JSON.stringify(data) } : {}),
    },
    body: bytes || JSON.stringify(data),
  })
}

async function call(data: object, bytes?: Blob): Promise<Result> {
  let response: Response
  try {
    response = await send(data, bytes)
  } catch {
    // A dropped response may hide a completed write. Only repeat status reads.
    if (!('action' in data && data.action === 'status'))
      throw Error('No reply from ACS Admin. Check your connection and retry. Your queue is safe.')
    try {
      response = await send(data)
    } catch {
      throw new OwnerUnavailable('Could not reach ACS Admin to check Google access. Check your network and try again.')
    }
  }
  const result = await response.json().catch(() => null)
  if (response.status === 503 && result?.error) throw new OwnerUnavailable(result.error)
  if (!response.ok || !result || result.error)
    throw Error(result?.error || 'Upload interrupted. Check your connection and retry.')
  return result
}

export async function reuseConnection() {
  const { target } = await call({ action: 'reuse' })
  if (!target) throw Error('Could not verify the previous Google connection.')
  return target
}

export async function ownerDestination(code?: string) {
  const { target } = await call(code ? { action: 'connect', code } : { action: 'status' })
  if (!target) throw Error('Check the upload owner’s Google connection.')
  return target
}

export async function relaySync(
  target: Destination,
  job: Job,
  checkpoint: (job: Job) => Promise<void>,
): Promise<Receipt> {
  if (
    job.target &&
    (job.target.sheet !== target.sheet ||
      job.target.root !== target.root ||
      job.target.account.toLowerCase() !== target.account.toLowerCase())
  )
    throw Error(
      'Different upload destination. Keep this item and check the original account, folder and spreadsheet.',
    )
  if (job.ids && !job.target) throw Error('Check the original destination for this upload.')
  if (!job.target) await checkpoint({ ...job, target })
  const files = [...job.photos, ...(job.voice ? [job.voice] : [])]
  const product = {
    code: job.code,
    root: target.root,
    sheet: target.sheet,
    files: files.map((f) => ({ size: f.size, type: f.type.split(';')[0].toLowerCase() })),
  }
  const ids = job.ids || (await call({ action: 'reserve', ...product })).ids
  if (ids?.length !== files.length + 1) throw Error('Missing Drive file IDs.')
  if (!job.ids) await checkpoint({ ...job, target, ids })
  const begin = await call({ action: 'begin', ids, ...product })
  if (begin.tickets?.length !== files.length) throw Error('Missing Drive upload sessions.')
  for (const [i, file] of files.entries()) {
    const ticket = begin.tickets[i]
    if (!ticket) continue
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      await call({ ticket, offset }, file.slice(offset, offset + chunkSize))
    }
  }
  const { saved } = await call({ action: 'finish', ids, ...product })
  if (!saved) throw Error('Could not verify the upload. Retry this product.')
  return saved
}

export async function disconnectOwner() {
  await call({ action: 'disconnect' })
}
