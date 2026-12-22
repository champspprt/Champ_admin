import { createHmac } from 'node:crypto'

// No credentials or raw Apps Script responses may cross the server boundary.
export class ScriptError extends Error {
  constructor(message: string, readonly retryable = false) { super(message) }
}

const errors: Record<string, string> = {
  signature: 'Check that ACS_SCRIPT_SECRET matches the upload script.',
  destination: 'Check the upload folder and spreadsheet IDs.',
  headers: 'Check the five ACS Uploads column names.',
  private: 'Set the Drive folder, upload spreadsheet and media to Restricted, owner only.',
  conflict: 'Product ID or file conflict. Check the original folder and row before retrying.',
  busy: 'Another upload is finishing. Retry shortly.',
  missing: 'Drive has not confirmed every file. Retry the product.',
  drive: 'Could not start the transfer. Check Drive API v3 and Drive storage.',
  setup: 'Check the upload script deployment, Drive API v3 and owner permissions.',
}

export function scriptConfig(env: Record<string, string | undefined>) {
  const url = env.ACS_SCRIPT_URL?.trim()
  const secret = env.ACS_SCRIPT_SECRET?.trim()
  if (!url && !secret) return null
  if (!url || !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) ||
      !secret || secret.length < 32)
    return { issue: 'Set ACS_SCRIPT_URL (ending in /exec) and ACS_SCRIPT_SECRET in Admin.' } as const
  const root = env.ACS_UPLOAD_FOLDER_ID?.trim()
  const sheet = env.ACS_UPLOAD_SHEET_ID?.trim()
  if (!!root !== !!sheet || [root, sheet].some(value => value && !/^[\w-]+$/.test(value)))
    return { issue: 'Set both ACS_UPLOAD_FOLDER_ID and ACS_UPLOAD_SHEET_ID or leave both empty.' } as const
  return { url, secret, root, sheet } as const
}

export async function callScript(url: string, secret: string, data: object): Promise<unknown> {
  const payload = JSON.stringify({ ...data, time: Date.now() })
  const signature = createHmac('sha256', secret).update(payload).digest('base64')
  const options = { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(50000) } as const
  const accessError = 'Check the Apps Script /exec URL, Execute as Me and access for Anyone.'
  let result
  try {
    let res = await fetch(url, {
      ...options, method: 'POST', body: JSON.stringify({ payload, signature }),
      headers: { 'Content-Type': 'application/json' },
    })
    // ContentService issues a one-time GET redirect. Never forward the signed body.
    if (res.status === 302 || res.status === 303) {
      const location = new URL(res.headers.get('location') || '')
      if (location.origin !== 'https://script.googleusercontent.com') throw Error()
      res = await fetch(location, options)
    }
    if (!res.ok) throw Error()
    result = await res.json()
  } catch {
    throw new ScriptError(accessError, true)
  }
  if (result?.error)
    throw new ScriptError(Object.hasOwn(errors, result.error) ? errors[result.error] : errors.setup,
      ['busy', 'missing'].includes(result.error))
  return result
}
