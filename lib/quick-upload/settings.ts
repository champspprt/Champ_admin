import 'server-only'
import { cookies } from 'next/headers'
import { scriptConfig } from './script'
import { uploadConfig } from './config'
import { googleCookie } from './session'

// Keep the direct page and the in-place controls on the same permission check.
// The API also verifies the authenticated owner before any connection change.
export async function uploadSettings(email?: string) {
  const script = scriptConfig(process.env)
  if (script) return { settings: null, issue: script.issue || '' }
  const { owner, issue, deviceOnly } = uploadConfig(process.env)
  if (!owner || owner !== email?.trim().toLowerCase()) {
    return { issue, settings: null }
  }
  return {
    issue,
    settings: {
      clientId: process.env.GOOGLE_CLIENT_ID?.trim() || '',
      deviceOnly,
      // Only the authenticated sole owner can use browser-based recovery.
      directIds: deviceOnly && !issue ? {
        root: process.env.ACS_UPLOAD_FOLDER_ID?.trim(),
        sheet: process.env.ACS_UPLOAD_SHEET_ID?.trim(),
      } : undefined,
      setupIssue: issue,
      canReuse: (await cookies()).has(googleCookie),
    },
  }
}
