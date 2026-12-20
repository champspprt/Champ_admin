import type { Destination, Job, Receipt } from './queue'

export const chunkSize = 3 * 1024 * 1024
export const formats: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/avif': 'avif',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
}

export function uploadName(type: string, index: number) {
  const stem = type.startsWith('audio/')
    ? 'voice'
    : index === 0
      ? 'main'
      : 'extra-' + String(index).padStart(2, '0')
  return stem + '.' + formats[type]
}

type Result = { target?: Destination; tickets?: (string | null)[]; saved?: Receipt; error?: string }
async function call(data: object, bytes?: Blob): Promise<Result> {
  const response = await fetch('/api/admin/quick-upload', {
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
  const result = await response.json().catch(() => null)
  if (!response.ok || !result || result.error)
    throw Error(result?.error || 'Upload interrupted. Check your connection and retry.')
  return result
}

export async function scriptDestination() {
  const { target } = await call({ action: 'status' })
  if (!target) throw Error('Check the Apps Script setup.')
  return target
}

export async function scriptSync(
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
  if (!job.target) await checkpoint({ ...job, target })
  const files = [...job.photos, ...(job.voice ? [job.voice] : [])]
  const product = {
    code: job.code,
    root: target.root,
    sheet: target.sheet,
    files: files.map((f) => ({ size: f.size, type: f.type.split(';')[0].toLowerCase() })),
  }
  const begin = await call({ action: 'begin', ...product })
  if (begin.saved) return begin.saved
  if (begin.tickets?.length !== files.length) throw Error('Missing Drive upload sessions.')
  for (const [i, file] of files.entries()) {
    const ticket = begin.tickets[i]
    if (!ticket) continue
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      await call({ ticket, offset }, file.slice(offset, offset + chunkSize))
    }
  }
  const { saved } = await call({ action: 'finish', ...product })
  if (!saved) throw Error('Could not verify the upload. Retry this product.')
  return saved
}
