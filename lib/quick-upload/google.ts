import type { Monitor } from './transfer'
import type { Job, Destination, Receipt } from './queue'

type OAuthResult = { access_token?: string; error?: string }
type TokenClient = { requestAccessToken(options: { prompt: string }): void }
interface View {
  setIncludeFolders(value: boolean): View
  setSelectFolderEnabled(value: boolean): View
  setMimeTypes(value: string): View
}
interface Picker {
  setAppId(id: string): Picker
  setDeveloperKey(key: string): Picker
  setOAuthToken(token: string): Picker
  addView(view: View): Picker
  setCallback(cb: (event: { action: string; docs?: { id: string }[] }) => void): Picker
  build(): { setVisible(show: boolean): void }
}
type Google = {
  accounts: {
    oauth2: {
      initCodeClient(options: {
        client_id: string
        scope: string
        ux_mode: string
        select_account: boolean
        include_granted_scopes: boolean
        callback: (result: { code?: string }) => void
        error_callback: () => void
      }): { requestCode(): void }
      initTokenClient(options: {
        client_id: string
        include_granted_scopes: boolean
        scope: string
        callback: (result: OAuthResult) => void
        error_callback: () => void
      }): TokenClient
    }
  }
  picker: { PickerBuilder: new () => Picker; DocsView: new () => View }
}
const google = () => (window as unknown as { google: Google }).google

export function authorize(clientId: string, readCatalog = false) {
  return new Promise<string>((resolve, reject) => {
    const fail = () => reject(new Error('Connect Google again and allow access to selected files.'))
    if (!google()?.accounts)
      return reject(new Error('Google sign-in is loading. Try again shortly.'))
    const client = google().accounts.oauth2.initTokenClient({
      client_id: clientId,
      include_granted_scopes: false,
      scope: readCatalog
        ? 'https://www.googleapis.com/auth/drive.readonly'
        : 'https://www.googleapis.com/auth/drive.file',
      callback: (r) => (r.access_token ? resolve(r.access_token) : fail()),
      error_callback: fail,
    })
    client.requestAccessToken({ prompt: 'select_account' })
  })
}

export function pick(token: string, clientId: string, key: string, folder: boolean) {
  return new Promise<string>((resolve, reject) => {
    const api = (window as Window & { gapi?: { load(name: string, cb: () => void): void } }).gapi
    if (!api) return reject(new Error('Google Picker is still loading. Please try again.'))
    api.load('picker', () => {
      const { PickerBuilder, DocsView } = google().picker
      const view = new DocsView()
        .setIncludeFolders(true)
        .setSelectFolderEnabled(folder)
        .setMimeTypes(folder ? folderMime : sheetMime)
      new PickerBuilder()
        .setAppId(clientId.split('-')[0])
        .setDeveloperKey(key)
        .setOAuthToken(token)
        .addView(view)
        .setCallback((e) => {
          if (e.action === 'picked') resolve(e.docs?.[0]?.id || '')
          if (e.action === 'cancel') resolve('')
        })
        .build()
        .setVisible(true)
    })
  })
}

const drive = 'https://www.googleapis.com/drive/v3'
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets'
const folderMime = 'application/vnd.google-apps.folder'
const sheetMime = 'application/vnd.google-apps.spreadsheet'
const uploads = {
  title: 'ACS Uploads',
  columns: ['Product ID', 'Edit Image', 'Extra Images', 'Voice', 'Status'],
  end: 'E',
}
const details = {
  title: 'ACS Details',
  columns: ['Product ID', 'Edited Image', 'Name', 'Price INR', 'Size', 'Condition', 'Notes'],
  end: 'G',
}
const previousHeader = [...uploads.columns, 'Folder', 'Created At', ...details.columns.slice(1)]
const fields = 'id,name,mimeType,shared,trashed,ownedByMe,size,parents'
type Meta = {
  id: string
  name: string
  mimeType: string
  shared: boolean
  trashed: boolean
  ownedByMe: boolean
  size?: string
  parents?: string[]
}
export class GoogleError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}

async function request(token: string, url: string, init: RequestInit = {}, monitor?: Monitor, index = 0) {
  const options: RequestInit = {
    ...init,
    cache: 'no-store',
    headers: {
      Authorization: 'Bearer ' + token,
      ...init.headers,
    },
    signal: AbortSignal.timeout(120000),
  }
  const response = monitor ? await monitor.send(url, options, index) : await fetch(url, options)
  if (!response.ok) {
    const reason = await response.json().catch(() => null)
    throw new GoogleError(
      response.status === 401
        ? 'Google session expired. Reconnect to continue.'
        : reason?.error?.message || 'Google request failed (' + response.status + ').',
      response.status,
    )
  }
  return response
}

async function json<T>(token: string, url: string, data?: unknown, method = 'POST'): Promise<T> {
  return (
    await request(
      token,
      url,
      data
        ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
        : {},
    )
  ).json()
}

export async function identity(token: string) {
  const { user } = await json<{ user: { emailAddress: string } }>(
    token,
    drive + '/about?fields=user(emailAddress)',
  )
  if (!user?.emailAddress) throw new Error('Could not verify this Google account.')
  return user.emailAddress
}

async function privateFile(token: string, id: string, mime: string) {
  if (!/^[\w-]+$/.test(id)) throw new Error('Invalid Google file ID.')
  const m = await json<Meta>(token, drive + '/files/' + id + '?fields=' + fields)
  // Drive can normalize browser MIME aliases for JPEG, iPhone M4A and WAV uploads.
  const sameType =
    m.mimeType === mime || (Object.hasOwn(formats, mime) && formats[mime] === formats[m.mimeType])
  if (m.trashed || !m.ownedByMe || m.shared || !sameType) {
    throw new Error('Choose an unshared folder and spreadsheet owned by this Google account.')
  }
  return m
}

export class DestinationError extends Error {}
export class MissingDestination extends Error {}

export function destinationKey(owner: string, account: string) {
  return 'acs-quick-target:' + owner + ':' + account.trim().toLowerCase()
}

export function restoreDestination(owner: string, account: string, jobs: Job[], storage: Storage) {
  const saved = storage.getItem(destinationKey(owner, account))
  if (saved) {
    const parsed: Destination = JSON.parse(saved)
    if (parsed.account.toLowerCase() !== account.toLowerCase() || !parsed.sheet || !parsed.root)
      throw new Error('Invalid saved destination.')
    return parsed
  }
  const matches = jobs.filter((j) => j.target?.account.toLowerCase() === account.toLowerCase())
  return matches.find((j) => !j.saved)?.target ?? matches.at(-1)?.target
}

async function defaultFile(token: string, folder: boolean, allowCreate: boolean, root?: string) {
  const name = folder ? 'ACS Product Uploads' : 'ACS Product Database'
  const mimeType = folder ? folderMime : sheetMime
  const role = folder ? 'intake-root' : 'intake-sheet'
  const query =
    "trashed=false and appProperties has { key='acsRole' and value='" +
    role +
    "' }" +
    (root ? " and '" + root + "' in parents" : '')
  const result = await json<{ files: Meta[]; nextPageToken?: string; incompleteSearch?: boolean }>(
    token,
    drive + '/files?fields=nextPageToken,incompleteSearch,files(id)&q=' + encodeURIComponent(query),
  )
  if (result.incompleteSearch || result.nextPageToken || result.files.length > 1)
    throw new DestinationError(
      'Multiple upload destinations found. Set ACS_UPLOAD_FOLDER_ID and ACS_UPLOAD_SHEET_ID to the original pair.',
    )
  if (result.files[0]) return result.files[0].id
  if (!allowCreate)
    throw new MissingDestination(
      name + ' was not found. Check the Google account and access before creating anything.',
    )
  return (
    await json<Meta>(token, drive + '/files?fields=id', {
      name,
      mimeType,
      appProperties: { acsRole: role },
      parents: root ? [root] : undefined,
    })
  ).id
}

function valuesUrl(sheet: string, range: string, tab = uploads.title) {
  return sheets + '/' + sheet + '/values/' + encodeURIComponent("'" + tab + "'!" + range)
}

async function values(token: string, sheet: string, range: string, tab = uploads.title) {
  return (await json<{ values?: string[][] }>(token, valuesUrl(sheet, range, tab))).values || []
}

export async function uploadHistory(token: string, sheet: string) {
  const rows = await values(token, sheet, 'A2:E')
  return rows.filter(row => row[0]).map(([code, main, extras, audio, status]) => ({
    code, status: status || '', voice: Boolean(audio),
    photos: Number(Boolean(main)) + (extras || '').split(/[\s,;]+/).filter(Boolean).length,
  }))
}

export async function prepare(
  token: string,
  account: string,
  folderId?: string,
  sheetId?: string,
  allowCreate = false,
) {
  const root = folderId || (await defaultFile(token, true, allowCreate))
  await privateFile(token, root, folderMime)
  const sheet = sheetId || (await defaultFile(token, false, allowCreate, root))
  await privateFile(token, sheet, sheetMime)
  const url = sheets + '/' + sheet
  const info = await json<{ sheets: { properties: { title: string; sheetId: number } }[] }>(
    token,
    url + '?fields=sheets(properties(title,sheetId))',
  )
  const requests: object[] = []
  const initialize = []
  for (const tab of [uploads, details]) {
    const current = info.sheets.find((s) => s.properties.title === tab.title)
    if (!current) {
      requests.push({
        addSheet: {
          properties: {
            title: tab.title,
            gridProperties: { frozenRowCount: 1, columnCount: tab.columns.length },
          },
        },
      })
    } else {
      const header = (await values(token, sheet, '1:1', tab.title))[0]
      if (header) {
        if (
          tab === uploads &&
          header.length === previousHeader.length &&
          previousHeader.every((name, i) => header[i] === name)
        ) {
          // Preserve historical rows and their links. Only collapse the former extra fields.
          requests.push({
            updateDimensionProperties: {
              range: {
                sheetId: current.properties.sheetId,
                dimension: 'COLUMNS',
                startIndex: uploads.columns.length,
                endIndex: previousHeader.length,
              },
              properties: { hiddenByUser: true },
              fields: 'hiddenByUser',
            },
          })
        } else if (
          header.length !== tab.columns.length ||
          tab.columns.some((name, i) => header[i] !== name)
        ) {
          throw new Error('Check the column names on ' + tab.title + '. No data was overwritten.')
        }
        continue
      }
      if ((await values(token, sheet, 'A2:' + tab.end, tab.title)).length)
        throw new Error(tab.title + ' already has data with no headers.')
    }
    initialize.push(tab)
  }
  if (requests.length) await json(token, url + ':batchUpdate', { requests })
  for (const tab of initialize) {
    await json(
      token,
      valuesUrl(sheet, 'A1:' + tab.end + '1', tab.title) + '?valueInputOption=RAW',
      { values: [tab.columns] },
      'PUT',
    )
  }
  return { account, root, sheet }
}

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
  'audio/m4a': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
}
const mime = (f: File) => f.type.split(';')[0].toLowerCase()
export function validFile(f: File, kind: 'image' | 'audio') {
  return (
    mime(f).startsWith(kind + '/') && !!formats[mime(f)] && f.size > 0 && f.size <= 30 * 1024 * 1024
  )
}

export async function reserveIds(token: string, count: number) {
  const generated = await json<{ ids: string[] }>(
    token,
    drive + '/files/generateIds?space=drive&count=' + count,
  )
  if (generated.ids.length !== count) throw new Error('Google could not reserve upload IDs.')
  return generated.ids
}

async function startTransfer(
  token: string,
  metadata: { id: string; name: string; mimeType: string; parents: string[] },
  size: number,
) {
  const { mimeType } = metadata
  const start = await request(
    token,
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(size),
      },
      body: JSON.stringify(metadata),
    },
  )
  const location = start.headers.get('location')
  if (!location || new URL(location).origin !== 'https://www.googleapis.com')
    throw new Error('Invalid Drive upload session.')
  return location
}

async function ensureFile(token: string, id: string, parent: string, name: string, file?: File, monitor?: Monitor, index = 0) {
  const mimeType = file ? mime(file) : folderMime
  const metadata = { id, name, mimeType, parents: [parent] }
  // Drive rejects a second create with an allocated ID, including retries after a lost response.
  try {
    if (!file) await json(token, drive + '/files', metadata)
    else if (file.size <= 5 * 1024 * 1024) {
      // Small files can go in one request without a cross-origin Location header.
      const boundary = 'acs-' + crypto.randomUUID()
      const body = new Blob([
        '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
        JSON.stringify(metadata),
        '\r\n--' + boundary + '\r\nContent-Type: ' + mimeType + '\r\n\r\n',
        file,
        '\r\n--' + boundary + '--\r\n',
      ])
      await request(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
        method: 'POST',
        headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
        body,
      }, monitor, index)
    } else {
      const location = await startTransfer(token, metadata, file.size)
      await request(token, location, {
        method: 'PUT',
        headers: { 'Content-Type': mimeType },
        body: file,
      }, monitor, index)
    }
  } catch (e) {
    if (!(e instanceof GoogleError && e.status === 409)) throw e
  }
  const saved = await privateFile(token, id, mimeType)
  if (
    saved.name !== name ||
    !saved.parents?.includes(parent) ||
    (file && Number(saved.size) !== file.size)
  ) {
    throw new Error('Could not verify ' + name + ' in Drive.')
  }
  return 'https://drive.google.com/file/d/' + id + '/view'
}

function sameDestination(a: Destination, b: Destination) {
  return a.account.toLowerCase() === b.account.toLowerCase() &&
    a.root === b.root && a.sheet === b.sheet
}

// Never create a replacement folder or sheet when recovering the original queue.
export async function directDestination(
  token: string,
  pins: { root?: string; sheet?: string },
  jobs: Pick<Job, 'target' | 'saved'>[],
) {
  const pending = jobs.filter((j) => !j.saved)
  const original = pending.find((j) => j.target)?.target ?? jobs.filter((j) => j.saved).at(-1)?.target
  if (!!pins.root !== !!pins.sheet) throw Error('Check the configured folder and spreadsheet IDs.')
  const target = await existingDestination(token, pins.root || original?.root, pins.sheet || original?.sheet)
  if ((original && !sameDestination(original, target)) ||
      pending.some((j) => j.target && !sameDestination(j.target, target))) {
    throw Error('Choose the original Google account and upload destination for this queue.')
  }
  return target
}

export async function syncJob(
  token: string,
  target: Destination,
  job: Job,
  checkpoint: (job: Job) => Promise<void>,
  monitor?: Monitor,
): Promise<Receipt> {
  if (job.target && !sameDestination(job.target, target)) {
    throw new Error('Reconnect the original Drive account, folder and spreadsheet for this item.')
  }
  const files = [...job.photos, ...(job.voice ? [job.voice] : [])]
  if (!job.photos.length || job.photos.length > 12 ||
      job.photos.some((f) => !validFile(f, 'image')) || (job.voice && !validFile(job.voice, 'audio')))
    throw Error('Check the queued photos and voice file.')
  if (job.ids && !job.target) throw Error('Check the original destination for this upload.')
  await checkDestination(token, target)
  const ids = job.ids || (await reserveIds(token, files.length + 1))
  if (ids.length !== files.length + 1 || new Set(ids).size !== ids.length ||
      ids.some((id) => !/^[\w-]{1,200}$/.test(id))) throw Error('Invalid reserved Drive IDs.')
  if (!job.ids) await checkpoint({ ...job, ids, target })
  const [folder, ...media] = ids
  if (!(await confirmed(token, folder, target.root, job.code, folderMime)))
    await ensureFile(token, folder, target.root, job.code)
  for (const [i, file] of files.entries()) {
    const name = uploadName(mime(file), i)
    if (!(await confirmed(token, media[i], folder, name, mime(file), file.size)))
      await ensureFile(token, media[i], folder, name, file, monitor, i)
    monitor?.accepted(i, file.size)
  }
  return finishBatch(token, target, {
    ids,
    code: job.code,
    files: files.map((f) => ({ size: f.size, type: mime(f) })),
  })
}

async function recordUpload(
  token: string,
  sheet: string,
  code: string,
  folderId: string,
  links: string[],
  hasVoice: boolean,
): Promise<Receipt> {
  const audio = hasVoice ? links.pop()! : ''
  const [main, ...extras] = links
  const folder = 'https://drive.google.com/drive/folders/' + folderId
  const row = [code, main, extras.join('\n'), audio, 'NEW']
  const header = (await values(token, sheet, 'A1:E1'))[0]
  if (uploads.columns.some((name, i) => header?.[i] !== name))
    throw new DestinationError('Check the ACS Uploads headers before retrying.')
  const find = async () => {
    const positions = (await values(token, sheet, 'A:A')).flatMap((r, i) =>
      r[0] === code ? [i + 1] : [],
    )
    if (positions.length > 1) throw Error('Duplicate Product ID in ACS Uploads.')
    return positions[0] || 0
  }
  let position = await find()
  if (!position) {
    await json(
      token,
      valuesUrl(sheet, 'A:E') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',
      { values: [row] },
    )
    position = await find()
  }
  const actual = position ? (await values(token, sheet, 'A' + position + ':E' + position))[0] : null
  if (!actual?.[4]?.trim() || [0, 1, 2, 3].some((i) => (actual?.[i] || '') !== row[i]))
    throw new Error('Check the existing Sheet row for ' + code + '.')
  return { main, extras, audio, folder }
}

export async function googleSession(
  action: 'connect' | 'resume' | 'disconnect',
  code?: string,
): Promise<string | null> {
  const response = await fetch('/api/admin/google-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-ACS-Upload': '1' },
    body: JSON.stringify({ action, code }),
    cache: 'no-store',
  })
  const result = await response.json()
  if (!response.ok) throw Error(result.error || 'Could not connect Google.')
  return result.token
}

export function googleCode(clientId: string) {
  return new Promise<string>((resolve, reject) => {
    const fail = () => reject(Error('Allow Google access and try again.'))
    if (!google()?.accounts) return reject(Error('Google sign-in is loading. Try again shortly.'))
    google()
      .accounts.oauth2.initCodeClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/drive.file',
        ux_mode: 'popup',
        select_account: true,
        include_granted_scopes: false,
        callback: (result) => (result.code ? resolve(result.code) : fail()),
        error_callback: fail,
      })
      .requestCode()
  })
}

export async function rememberGoogle(clientId: string) {
  const token = await googleSession('connect', await googleCode(clientId))
  if (!token) throw Error('Connect Google again.')
  return token
}

export function uploadName(type: string, index: number) {
  const stem = type.startsWith('audio/')
    ? 'voice'
    : index === 0
      ? 'main'
      : 'extra-' + String(index).padStart(2, '0')
  return stem + '.' + formats[type]
}

// Shared uploads only use an existing destination. Check it before granting any write.
export async function checkDestination(token: string, { root, sheet }: Destination) {
  async function check(id: string, mime: string, label: string) {
    try {
      await privateFile(token, id, mime)
    } catch (e) {
      if (e instanceof GoogleError && e.status === 404)
        throw new DestinationError(
          'Cannot find the upload ' +
            label +
            '. Check the ID and grant the original Google app access to this file.',
        )
      if (e instanceof GoogleError) throw e
      if (e instanceof Error && e.message.includes('unshared'))
        throw new DestinationError(
          'The upload ' + label + ' must be private and owned by this Google account.',
        )
      throw e
    }
  }
  await Promise.all([check(root, folderMime, 'folder'), check(sheet, sheetMime, 'spreadsheet')])
  const header = (
    await values(token, sheet, 'A1:E1').catch((e) => {
      if (e instanceof GoogleError && e.status === 400)
        throw new DestinationError(
          'Check that the upload spreadsheet contains a tab named ACS Uploads.',
        )
      if (e instanceof GoogleError && e.status === 403)
        throw new DestinationError(
          'Sheets access denied. Check the Sheets API and spreadsheet permissions.',
        )
      throw e
    })
  )[0]
  if (uploads.columns.some((name, i) => header?.[i] !== name))
    throw new DestinationError('Check the ACS Uploads headers before retrying.')
}

export async function existingDestination(token: string, folder?: string, spreadsheet?: string) {
  const account = await identity(token)
  const root = folder || (await defaultFile(token, true, false))
  const sheet = spreadsheet || (await defaultFile(token, false, false, root))
  const target = { account, root, sheet }
  await checkDestination(token, target)
  return target
}

type Batch = { code: string; ids: string[]; files: { type: string; size: number }[] }

async function confirmed(
  token: string,
  id: string,
  parent: string,
  name: string,
  type: string,
  size?: number,
) {
  try {
    const file = await privateFile(token, id, type)
    if (
      file.name !== name ||
      !file.parents?.includes(parent) ||
      (size && Number(file.size) !== size)
    )
      throw Error('Drive file conflict.')
    return true
  } catch (e) {
    if (e instanceof GoogleError && e.status === 404) return false
    throw e
  }
}

export async function beginBatch(token: string, target: Destination, { code, ids, files }: Batch) {
  const [folder, ...media] = ids
  if (!(await confirmed(token, folder, target.root, code, folderMime)))
    await ensureFile(token, folder, target.root, code)
  return Promise.all(
    files.map(async ({ type, size }, i) => {
      const name = uploadName(type, i)
      const id = media[i]
      if (await confirmed(token, id, folder, name, type, size)) return null
      return startTransfer(token, { id, name, mimeType: type, parents: [folder] }, size)
    }),
  )
}

export class SheetConfirmationError extends Error {}

export async function finishBatch(token: string, target: Destination, { code, ids, files }: Batch) {
  const [folder, ...media] = ids
  if (!(await confirmed(token, folder, target.root, code, folderMime)))
    throw Error('Missing folder.')
  const links = await Promise.all(
    files.map(async ({ type, size }, i) => {
      if (!(await confirmed(token, media[i], folder, uploadName(type, i), type, size)))
        throw Error('Missing media.')
      return 'https://drive.google.com/file/d/' + media[i] + '/view'
    }),
  )
  return recordUpload(
    token,
    target.sheet,
    code,
    folder,
    links,
    files.some((f) => f.type.startsWith('audio/')),
  ).catch(() => {
    throw new SheetConfirmationError(
      'Drive files verified. Could not confirm one matching ACS Uploads row. Check the sheet and retry.',
    )
  })
}
