import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { isAllowedAdmin } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/server'
import { open, seal } from './session'
import { existingDestination, checkDestination } from './google'
import type { Destination } from './queue'

const bucket = 'acs-private-google'
type Connection = { refresh: string; target: Destination; version: string }
export class SetupError extends Error {}
export const uploadOwner = () => process.env.ACS_UPLOAD_OWNER_EMAIL?.trim().toLowerCase()

// Only the server can use this connection. Never put it in user metadata or a public bucket.
export async function ownerStore(origin: string) {
  const owner = uploadOwner()
  const client_id = process.env.GOOGLE_CLIENT_ID?.trim()
  const client_secret = process.env.GOOGLE_CLIENT_SECRET?.trim()
  if (
    !owner ||
    !isAllowedAdmin(owner) ||
    !client_id ||
    !client_secret ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  )
    throw new SetupError(
      'Check ACS_UPLOAD_OWNER_EMAIL, the Google web client ID and secret, and SUPABASE_SERVICE_ROLE_KEY.',
    )
  const root = process.env.ACS_UPLOAD_FOLDER_ID?.trim()
  const sheet = process.env.ACS_UPLOAD_SHEET_ID?.trim()
  if (!!root !== !!sheet) throw new SetupError('Set both Quick Upload destination IDs together.')
  const binding = JSON.stringify(['owner-grant', origin, client_id, owner])
  const path = createHash('sha256').update(binding).digest('hex') + '.bin'
  const { storage } = await createAdminClient()
  const vault = storage.from(bucket)
  const unavailable = new SetupError(
    'Check the private acs-private-google bucket and the Supabase service key.',
  )
  const reconnect = new SetupError('The upload owner needs to connect Google for this site.')
  const destinationError = new SetupError(
    'Check the original private folder, spreadsheet, ACS Uploads headers and Google app access.',
  )

  async function read(): Promise<Connection> {
    const { data, error } = await vault.download(path)
    if (error || !data) {
      if (error && !/not.found|does not exist/i.test(error.message)) throw unavailable
      throw reconnect
    }
    const value = open(await data.text(), client_secret!, binding)
    if (!value) throw reconnect
    const saved: Connection = JSON.parse(value)
    if (root && (root !== saved.target.root || sheet !== saved.target.sheet))
      throw new SetupError('Destination settings changed. The owner must reconnect Google.')
    return saved
  }

  async function save(connection: Connection) {
    const { data } = await storage.getBucket(bucket)
    if (!data) await storage.createBucket(bucket, { public: false, fileSizeLimit: 16384 })
    const info = data || (await storage.getBucket(bucket)).data
    if (info?.public !== false) throw unavailable
    // The refresh credential remains valid until Google expiry, revocation or owner removal.
    const encrypted = seal(JSON.stringify(connection), client_secret!, binding, null)
    const { error } = await vault.upload(path, Buffer.from(encrypted), {
      upsert: true,
      contentType: 'application/octet-stream',
      cacheControl: '0',
    })
    if (error) throw unavailable
  }

  async function exchange(fields: Record<string, string>) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({
        client_id: client_id!,
        client_secret: client_secret!,
        ...fields,
      }),
    })
    const grant = await res.json()
    if (!res.ok || !grant.access_token) {
      if (grant.error === 'invalid_grant') throw reconnect
      throw new SetupError('Check Google OAuth settings and retry.')
    }
    return grant as { access_token: string; refresh_token?: string }
  }

  return {
    read,
    secret: client_secret,
    async connect(code: string) {
      const grant = await exchange({ grant_type: 'authorization_code', code, redirect_uri: origin })
      if (!grant.refresh_token)
        throw new SetupError(
          'Google did not grant offline access. Remove this app in Google Account permissions and connect again.',
        )
      const target = await existingDestination(grant.access_token, root, sheet).catch(() => {
        throw destinationError
      })
      await save({ refresh: grant.refresh_token, target, version: randomUUID() })
      return target
    },
    async disconnect() {
      const { error } = await vault.remove([path])
      if (error) throw unavailable
    },
    async access(connection: Connection) {
      const grant = await exchange({
        grant_type: 'refresh_token',
        refresh_token: connection.refresh,
      })
      await checkDestination(grant.access_token, connection.target).catch(() => {
        throw destinationError
      })
      return grant.access_token
    },
  }
}
