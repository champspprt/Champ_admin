import { setTimeout as delay } from 'node:timers/promises'
import { del, get, put } from '@vercel/blob'
import sharp from 'sharp'
import { restoreSparkle } from './catalog-sparkle'

export const chunk = 3 * 1024 * 1024
export const filePattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.webp$/
export const blobKey = (name: string) => 'blob:catalog/' + name
export const mediaUrl = (origin: string, name: string) => origin + '/api/catalog-media/' + name

export function canView(isAdmin: boolean, status?: string) {
  return isAdmin || status === 'available' || status === 'reserved' || status === 'sold'
}

export async function compressPhoto(bytes: Buffer, catalogSync = false) {
  if (!bytes.length || bytes.length > 10 * chunk) throw Error('Invalid image length')
  const input = sharp(bytes, { limitInputPixels: 50000000, failOn: 'error' })
  const meta = await input.metadata()
  if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) !== 1)
    throw Error('Expected a still JPEG, PNG or WebP photo')
  let source = input
  // Bound raw memory to 8 MB, and reuse the decoded pixels for all WebP attempts.
  if (catalogSync && meta.format === 'png' && meta.depth === 'uchar' && meta.space === 'srgb' &&
      meta.width >= 512 && meta.height >= 512 && meta.width * meta.height <= 2_000_000 &&
      (!meta.orientation || meta.orientation === 1)) {
    const { data, info } = await input.raw().toBuffer({ resolveWithObject: true })
    const { width, height, channels } = info
    restoreSparkle(data, width, height, channels)
    source = sharp(data, { raw: { width, height, channels } })
  }
  for (const [size, quality] of [[1600, 82], [1440, 76], [1200, 72], [960, 68]]) {
    const photo = await source.clone().rotate()
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality }).toBuffer()
    if (photo.length <= 300 * 1024 || size === 960) return photo
  }
  throw Error('Could not compress image')
}

type ReportStage = (stage: 'blob-part-write' | 'blob-part-read' | 'photo-compress' | 'blob-photo-write') => void

async function readPart(key: string) {
  const item = await get(key, { access: 'private', useCache: false })
  if (!item?.stream) throw Error('Missing photo segment')
  // Blob reports size 0 when Content-Length is absent. Count the actual bytes.
  const bytes = Buffer.alloc(chunk)
  let offset = 0
  const reader = item.stream.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.byteLength > chunk) {
        await reader.cancel()
        throw Error('Oversized photo segment')
      }
      bytes.set(value, offset)
      offset += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
  if (offset !== chunk) throw Error('Incomplete photo segment')
  return bytes
}

// Original chunks have a one-day expiry as a backstop if the sender disappears.
export async function receivePart(bytes: Buffer, upload: string, part: number, size: number, report?: ReportStage) {
  if (bytes.length !== Math.min(chunk, size - part * chunk) || !bytes.length)
    throw Error('Invalid image part')
  const count = Math.ceil(size / chunk)
  const keys = Array.from({ length: count - 1 }, (_, i) => 'catalog-inbox/' + upload + '/' + i)
  if (part < count - 1) {
    report?.('blob-part-write')
    await put(keys[part], bytes, { access: 'private', ttlDays: 1, addRandomSuffix: false, allowOverwrite: true,
      contentType: 'application/octet-stream' })
    return null
  }
  const parts: Buffer[] = []
  for (const key of keys) {
    report?.('blob-part-read')
    try {
      parts.push(await readPart(key))
    } catch {
      // Retry only the failed read once before asking Apps Script to resend the photo.
      await delay(500)
      parts.push(await readPart(key))
    }
  }
  const image = await savePhoto(Buffer.concat([...parts, bytes]), true, report)
  if (keys.length) await del(keys).catch(() => console.warn('Temporary photo parts expire automatically'))
  return image
}

export async function savePhoto(bytes: Buffer, catalogSync = false, report?: ReportStage) {
  report?.('photo-compress')
  const photo = await compressPhoto(bytes, catalogSync)
  const name = crypto.randomUUID() + '.webp'
  report?.('blob-photo-write')
  await put('catalog/' + name, photo, { access: 'private', contentType: 'image/webp' })
  return name
}

export async function removeBlobKeys(keys: string[]) {
  const paths = keys.filter(k => k.startsWith('blob:catalog/') && filePattern.test(k.slice(13)))
    .map(k => k.slice(5))
  if (paths.length) await del(paths)
}
