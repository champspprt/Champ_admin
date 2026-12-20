import type { Job, Receipt } from './queue'

export const privateBucket = 'acs-private-intake'
export const productCode = /^ACS-[A-Z0-9]{1,16}-[A-F0-9]{6}$/
export const privateFiles = '/admin/quick-upload/files'
export type Media = { type: string; size: number }

export async function privateSync(job: Job): Promise<Receipt> {
  if (job.target || job.ids) throw Error('This item is already assigned to Drive.')
  const files = [...job.photos, ...(job.voice ? [job.voice] : [])]
  const media = files.map((f) => ({ size: f.size, type: f.type.split(';')[0].toLowerCase() }))
  async function request(action: 'begin' | 'finish') {
    const response = await fetch('/api/admin/quick-upload/private', {
      method: 'POST',
      cache: 'no-store',
      signal: AbortSignal.timeout(60000),
      headers: { 'X-ACS-Upload': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, code: job.code, files: media }),
    })
    const data = await response.json().catch(() => null)
    if (!response.ok || !data || data.error)
      throw Error(data?.error || 'Private storage unavailable. Retry this product.')
    return data
  }
  const { urls } = await request('begin')
  if (!Array.isArray(urls) || urls.length !== files.length)
    throw Error('Missing private upload links.')
  for (const [i, url] of urls.entries()) {
    if (url === null) continue
    const response = await fetch(url, {
      method: 'PUT',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(180000),
      headers: { 'Content-Type': media[i].type, 'x-upsert': 'false', 'cache-control': 'max-age=0' },
      body: files[i],
    })
    if (!response.ok) throw Error('Upload interrupted. Retry to send the remaining files.')
  }
  const { names } = await request('finish')
  if (!Array.isArray(names) || names.length !== files.length)
    throw Error('Could not verify all files.')
  // Only stable admin routes go into IndexedDB. Generate fresh read links on demand.
  const folder = privateFiles + '?code=' + encodeURIComponent(job.code)
  return {
    folder,
    main: names[0],
    extras: names.slice(1, job.photos.length),
    audio: job.voice ? names.at(-1) : '',
  }
}
