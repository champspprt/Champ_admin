import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'

export const ownerCookie = 'acs_owner_device'
export const googleCookie = 'acs_upload_grant'
export const lifetime = 30 * 24 * 3600

function key(secret: string, binding: string) {
  return Buffer.from(hkdfSync('sha256', secret, 'acs-upload-v1', binding, 32))
}

export function seal(
  token: string,
  secret: string,
  binding: string,
  ttl: number | null = lifetime,
) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(secret, binding), iv)
  const payload = cipher.update(
    JSON.stringify({ token, until: ttl === null ? null : Date.now() + ttl * 1000 }),
  )
  return Buffer.concat([iv, payload, cipher.final(), cipher.getAuthTag()]).toString('base64url')
}

export function open(value: string, secret: string, binding: string): string | null {
  try {
    const bytes = Buffer.from(value, 'base64url')
    const decipher = createDecipheriv('aes-256-gcm', key(secret, binding), bytes.subarray(0, 12))
    decipher.setAuthTag(bytes.subarray(-16))
    const data = JSON.parse(
      Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString(),
    )
    return (data.until === null || data.until > Date.now()) && typeof data.token === 'string'
      ? data.token
      : null
  } catch {
    return null
  }
}
