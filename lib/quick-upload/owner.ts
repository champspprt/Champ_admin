import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { cookies } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/server'
import { googleCookie, ownerCookie, open, seal, lifetime } from './session'
import {
  existingDestination,
  checkDestination,
  GoogleError,
  MissingDestination,
  DestinationError,
} from './google'
import { uploadConfig } from './config'
import type { Destination } from './queue'

const bucket = 'acs-private-google'
type Connection = { refresh: string; target: Destination; version: string }
export class SetupError extends Error {}

function destinationError(e: unknown): never {
  if (e instanceof DestinationError || e instanceof MissingDestination)
    throw new SetupError(e.message)
  if (e instanceof GoogleError) {
    if (e.status === 404)
      throw new SetupError(
        'The Google account or app cannot see the upload folder or spreadsheet. Use the original Google account and web client.',
      )
    if (e.status === 403)
      throw new SetupError(
        'Google denied access. Check Drive and Sheets APIs and the drive.file grant.',
      )
    if (e.status === 429 || e.status >= 500)
      throw new SetupError('Google is busy. Retry shortly without disconnecting.')
  }
  throw new SetupError('Could not check the Drive folder and spreadsheet. Retry the connection.')
}

// Preserve the original shared binding so existing owners do not need to reconnect.
export async function ownerStore(origin: string, adminId: string) {
  const { owner, deviceOnly, issue } = uploadConfig(process.env)
  if (issue || !owner) throw new SetupError(issue || 'Check the admin owner settings.')
  const client_id = process.env.GOOGLE_CLIENT_ID!.trim()
  const client_secret = process.env.GOOGLE_CLIENT_SECRET!.trim()
  const root = process.env.ACS_UPLOAD_FOLDER_ID?.trim()
  const sheet = process.env.ACS_UPLOAD_SHEET_ID?.trim()
  const binding = JSON.stringify(
    deviceOnly
      ? ['owner-device', origin, client_id, owner, adminId]
      : ['owner-grant', origin, client_id, owner],
  )
  const path = createHash('sha256').update(binding).digest('hex') + '.bin'
  const jar = await cookies()
  const storage = deviceOnly ? undefined : (await createAdminClient()).storage
  const vault = storage?.from(bucket)
  const unavailable = new SetupError(
    'Cannot access the private Google connection. Check SUPABASE_SERVICE_ROLE_KEY and the acs-private-google bucket.',
  )
  const reconnect = new SetupError('The upload owner needs to authorize Drive in Owner settings.')

  async function read(): Promise<Connection> {
    let encrypted: string | undefined
    if (vault) {
      const { data, error } = await vault.download(path)
      if (error || !data) {
        if (error && !/not.found|does not exist|no such (key|bucket)/i.test(error.message))
          throw unavailable
        throw reconnect
      }
      encrypted = await data.text()
    } else encrypted = jar.get(ownerCookie)?.value
    if (!encrypted) throw reconnect
    const value = open(encrypted, client_secret, binding)
    if (!value)
      throw new SetupError(
        'Saved authorization expired or the Google client secret changed. Reconnect in Owner settings.',
      )
    const saved: Connection = JSON.parse(value)
    if (root && (root !== saved.target.root || sheet !== saved.target.sheet))
      throw new SetupError(
        'Destination settings changed. Check the original IDs before reconnecting.',
      )
    return saved
  }

  async function save(connection: Connection) {
    const encrypted = seal(
      JSON.stringify(connection),
      client_secret,
      binding,
      deviceOnly ? lifetime : null,
    )
    if (!storage || !vault) {
      if (encrypted.length > 3800)
        throw new SetupError('This grant needs shared storage. Set SUPABASE_SERVICE_ROLE_KEY.')
      jar.set(ownerCookie, encrypted, {
        httpOnly: true,
        secure: origin.startsWith('https:'),
        sameSite: 'strict',
        path: '/',
        maxAge: lifetime,
      })
      return
    }
    const { data } = await storage.getBucket(bucket)
    if (!data) await storage.createBucket(bucket, { public: false, fileSizeLimit: 16384 })
    const info = data || (await storage.getBucket(bucket)).data
    if (info?.public !== false) throw unavailable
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
      body: new URLSearchParams({ client_id, client_secret, ...fields }),
    })
    const grant = await res.json()
    if (!res.ok || !grant.access_token) {
      if (grant.error === 'invalid_grant')
        throw new SetupError(
          fields.code
            ? 'Google rejected the sign-in code. Check the authorized JavaScript origin and try again.'
            : 'Google authorization expired or was revoked. The owner must reconnect. External apps in Testing usually expire after 7 days.',
        )
      if (grant.error === 'invalid_client')
        throw new SetupError(
          'Google rejected the web client (invalid_client). In Vercel Production, set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from the same Google web client, then redeploy.',
        )
      if (grant.error === 'redirect_uri_mismatch')
        throw new SetupError('Check the web client authorized JavaScript origin for this site.')
      throw new SetupError('Google token exchange failed. Retry from Owner settings.')
    }
    return grant as { access_token: string; refresh_token?: string }
  }
  const refreshGrant = (refresh_token: string) =>
    exchange({ grant_type: 'refresh_token', refresh_token })

  return {
    read,
    secret: client_secret,
    async connect(code?: string) {
      // A legacy per-user grant can only be promoted by its original owner on explicit request.
      const old = jar.get(googleCookie)?.value
      const previous =
        !code && old ? open(old, client_secret, JSON.stringify([adminId, origin, client_id])) : null
      if (!code && !previous)
        throw new SetupError(
          'No valid earlier Google connection in this browser. Connect the owner account.',
        )
      const grant = code
        ? await exchange({ grant_type: 'authorization_code', code, redirect_uri: origin })
        : await refreshGrant(previous!)
      const refresh = grant.refresh_token || previous
      if (!refresh)
        throw new SetupError(
          'Google did not return offline access. Try the earlier connection or renew the app permission in Google Account settings.',
        )
      const target = await existingDestination(grant.access_token, root, sheet).catch(
        destinationError,
      )
      // Check offline authorization before claiming that uploads will survive a reload.
      if (code) {
        const renewed = await refreshGrant(refresh)
        await checkDestination(renewed.access_token, target).catch(destinationError)
      }
      await save({ refresh, target, version: randomUUID() })
      if (old) jar.delete(googleCookie)
      return target
    },
    async disconnect() {
      if (vault) {
        const { error } = await vault.remove([path])
        if (error) throw unavailable
      }
      jar.delete(ownerCookie)
      jar.delete(googleCookie)
    },
    async access(connection: Connection) {
      const grant = await refreshGrant(connection.refresh)
      await checkDestination(grant.access_token, connection.target).catch(destinationError)
      return grant.access_token
    },
  }
}
