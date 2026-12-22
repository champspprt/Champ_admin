// Bound to the private ACS Product Catalog. Do not enable the earlier direct import timer.
// Use the production admin origin, without a trailing slash.
const CATALOG_ID = ''
const UPLOAD_ROOT_ID = ''
const ADMIN_ORIGIN = ''
const PART_SIZE = 3145728
const HEADERS = [
  'Product ID', 'Main Image (Edited)', 'Extra Images', 'Product Name', 'Price (INR)',
  'Size', 'Category', 'Brand', 'Condition', 'Primary Color', 'Description',
]
const SYNC_HEADERS = ['Sync Status', 'Sync Error', 'Retry Count', 'Synced At']
const MAX_RETRIES = 3
const LIMIT = 5


function onOpen() {
  SpreadsheetApp.getUi().createMenu('ACS Sync')
    .addItem('1. Create sync key', 'createSyncKey')
    .addItem('2. Preview only', 'previewCatalog')
    .addItem('3. Start READY sync every 5 minutes', 'installCatalogSync')
    .addItem('Sync now', 'syncNow')
    .addItem('Stop automatic sync', 'stopCatalogSync')
    .addToUi()
}

function owner_() {
  const file = DriveApp.getFileById(CATALOG_ID)
  const email = Session.getEffectiveUser().getEmail()
  if (!email || file.isTrashed() || file.getOwner().getEmail() !== email ||
      file.getSharingAccess() !== DriveApp.Access.PRIVATE ||
      file.getEditors().some(u => u.getEmail() !== email))
    throw Error('Use your own private catalog with no other editors.')
  if (!/^https:\/\/[a-z0-9.-]+$/.test(ADMIN_ORIGIN) || !/^[\w-]+$/.test(UPLOAD_ROOT_ID))
    throw Error('Set the admin HTTPS origin and upload root ID.')
}

function createSyncKey() {
  owner_()
  if (SpreadsheetApp.getActiveSpreadsheet().getId() !== CATALOG_ID) throw Error('Wrong spreadsheet.')
  const store = PropertiesService.getUserProperties()
  let key = store.getProperty('ACS_VERCEL_KEY')
  if (!key) {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '')
    store.setProperty('ACS_VERCEL_KEY', key)
  }
  if (!/^[0-9a-f]{64}$/i.test(key)) throw Error('Invalid key.')
  const html = HtmlService.createHtmlOutput(
    '<p>Copy this into the Admin Vercel Production variable CATALOG_SYNC_SECRET and redeploy. Keep private.</p>' +
    '<input readonly style="width:98%" onclick="this.select()" value="' + key + '">')
  SpreadsheetApp.getUi().showModalDialog(html, 'ACS sync key')
}

function previewCatalog() {
  SpreadsheetApp.getUi().alert(runCatalog_(true))
}

function installCatalogSync() {
  owner_()
  const book = SpreadsheetApp.getActiveSpreadsheet()
  if (book.getId() !== CATALOG_ID) throw Error('Wrong spreadsheet.')
  const store = PropertiesService.getUserProperties()
  if (!store.getProperty('ACS_VERCEL_KEY')) throw Error('Create the sync key first.')
  const ui = SpreadsheetApp.getUi()
  if (ui.alert('Import READY drafts every 5 minutes? Product ID, edited cover and product name are required. Only mark a row READY after checking all fields and images.',
    ui.ButtonSet.YES_NO) !== ui.Button.YES) return
  readRows_()
  stopCatalogSync()
  ScriptApp.newTrigger('pollCatalog').timeBased().everyMinutes(5).create()
  ScriptApp.newTrigger('catalogEdited').forSpreadsheet(book).onEdit().create()
}

function catalogEdited(e) {
  if (!e || !e.range || e.source.getId() !== CATALOG_ID) return
  const range = e.range
  if (range.getColumn() > 12 || range.getLastColumn() < 12) return
  if (range.getSheet().getName() !== 'Products' || range.getLastRow() < 2) return
  return runCatalog_(false, { first: Math.max(2, range.getRow()), last: range.getLastRow() })
}

function stopCatalogSync() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (['syncCatalog', 'pollCatalog', 'catalogEdited'].includes(t.getHandlerFunction())) ScriptApp.deleteTrigger(t)
  })
}

function pollCatalog() {
  return runCatalog_(false, null, true)
}

function syncNow() {
  SpreadsheetApp.getUi().alert(syncCatalog())
}

function syncCatalog() {
  return runCatalog_(false)
}

function send_(key, data, bytes) {
  const headers = { Authorization: 'Bearer ' + key }
  if (bytes) headers['X-ACS-Photo'] = JSON.stringify(data)
  const response = UrlFetchApp.fetch(ADMIN_ORIGIN + '/api/catalog-sync', {
    method: 'post', headers, contentType: bytes ? 'application/octet-stream' : 'application/json',
    payload: bytes || JSON.stringify(data), followRedirects: false, muteHttpExceptions: true,
  })
  const code = response.getResponseCode()
  if (code !== 200) {
    const step = bytes ? 'photo part ' + (data.part + 1) : data.action
    let detail = ''
    try {
      const result = JSON.parse(response.getContentText())
      if (/^[a-z-]{3,40}$/.test(result.stage || '') && /^[a-zA-Z0-9-]{3,24}$/.test(result.reason || ''))
        detail = ' / ' + result.stage + ' / ' + result.reason
    } catch { /* Gateway errors may return HTML. */ }
    throw Error('ACS Admin HTTP ' + code + ' / ' + step + detail)
  }
  return JSON.parse(response.getContentText())
}

function readRows_(polling) {
  const sheet = SpreadsheetApp.openById(CATALOG_ID).getSheetByName('Products')
  if (!sheet || !sheet.getLastRow()) throw Error('Missing Products tab or headers.')
  const last = sheet.getLastRow()
  // Only read column L on idle ticks. Read all IDs before importing to catch duplicates.
  if (polling) {
    const statuses = sheet.getRange(1, 12, last, 1).getValues()
    if (statuses[0][0] !== 'Sync Status') throw Error('Check column L.')
    if (!statuses.some(([s]) => s === 'READY' || s === 'SYNCING')) return []
  }
  const data = sheet.getRange(1, 1, last, 15).getValues()
  const header = data.shift()
  HEADERS.concat(SYNC_HEADERS).forEach((name, i) => {
    if (String(header[i]).trim() !== name) throw Error('Check column ' + name)
  })
  return data.map((values, i) => ({
    sheet, line: i + 2, cells: fields_(values),
    status: values[11], error: values[12], retries: Number(values[13] || 0),
  }))
}

function fields_(values) {
  return values.slice(0, 11).map(v => String(v == null ? '' : v).trim())
}

// The script lock serializes our runs, but people may sort or edit during upload.
function mark_(item, status, error, retries) {
  const current = item.sheet.getRange(item.line, 1, 1, 15).getValues()[0]
  if (current[11] !== item.status || JSON.stringify(fields_(current)) !== JSON.stringify(item.cells))
    throw Error('Row changed during sync. Review Products.')
  item.sheet.getRange(item.line, 12, 1, 4).setValues([
    [status, error, retries, status === 'SYNCED' ? new Date() : ''],
  ])
  SpreadsheetApp.flush()
  item.status = status
}

function fileIds_(row) {
  const [id, main, extra] = row
  if (!/^[\w-]{1,120}$/.test(id)) throw Error('Check Product ID.')
  if (!main) throw Error('Waiting for edited cover.')
  const ids = new Set()
  for (const link of [main, ...extra.split(/[\s,;]+/)].filter(Boolean)) {
    const match = link.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|(?:open|uc)\?id=)([\w-]+)(?:[/?&#]|$)/)
    if (!match) throw Error('Check image link.')
    ids.add(match[1])
  }
  if (ids.size > 12) throw Error('Too many images.')
  return Array.from(ids)
}

function parent_(file) {
  const parents = file.getParents()
  if (!parents.hasNext()) throw Error('Missing parent folder.')
  const parent = parents.next()
  if (parents.hasNext() || parent.isTrashed()) throw Error('Check product folder.')
  return parent
}

// A row cannot point the sync at arbitrary files from the owner's Drive.
function image_(id, productId) {
  const file = DriveApp.getFileById(id)
  const folder = parent_(file)
  if (file.isTrashed() || folder.getName() !== productId || parent_(folder).getId() !== UPLOAD_ROOT_ID)
    throw Error('Image must be inside the matching product folder in ACS Product Uploads.')
  const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.getMimeType()]
  if (!extension || !file.getSize() || file.getSize() > 30 * 1024 * 1024)
    throw Error('Expected JPEG, PNG or WebP up to 30 MB.')
  return file
}


function upload_(key, file) {
  const bytes = file.getBlob().getBytes()
  const upload = Utilities.getUuid()
  let response
  for (let i = 0; i < bytes.length; i += PART_SIZE) {
    response = send_(key, { upload, part: i / PART_SIZE, size: bytes.length },
      bytes.slice(i, i + PART_SIZE))
  }
  if (!response || !response.photo) throw Error('No photo confirmation.')
  return response.photo
}

function runCatalog_(preview, edited, polling) {
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(polling ? 0 : 1000)) return 'Another sync is running.'
  try {
    owner_()
    const store = PropertiesService.getUserProperties()
    const key = store.getProperty('ACS_VERCEL_KEY')
    if (!key) throw Error('Create the sync key first.')
    const started = Date.now()
    const rows = readRows_(polling)
    if (!rows.length) return 'No READY rows.'
    const counts = new Map()
    for (const { cells } of rows) {
      const id = cells[0].toLowerCase()
      counts.set(id, (counts.get(id) || 0) + 1)
    }
    const state = store.getProperties()
    const prefix = 'blob/' + CATALOG_ID + '/'
    // An abandoned SYNCING row can be reclaimed only after acquiring this lock.
    const pending = rows.filter(({line, status}) => {
      if (edited && (line < edited.first || line > edited.last)) return false
      return status === 'READY' || (!edited && status === 'SYNCING')
    })
    if (!pending.length) return 'No READY rows.'
    const offset = edited ? 0 : Number(state.blobCursor || 0) % Math.max(1, pending.length)
    let attempted = 0, success = 0, failed = 0
    const report = []
    for (let i = 0; i < pending.length; i++) {
      const pos = (offset + i) % pending.length
      const item = pending[pos]
      const { cells, line } = item
      const id = cells[0].toLowerCase()
      const ref = prefix + id
      if (Date.now() - started > 200000 || (!preview && attempted >= LIMIT)) {
        if (!preview && !edited) store.setProperty('blobCursor', String(pos))
        report.push('More rows next run.')
        break
      }
      attempted++
      let retries = item.retries
      let permanent = true
      try {
        if (!Number.isInteger(retries) || retries < 0 || retries > MAX_RETRIES) {
          retries = 0
          throw Error('Check Retry Count.')
        }
        if (!id || !cells[1] || !cells[3]) throw Error('Complete Product ID, edited image and name.')
        if (counts.get(id) > 1) throw Error('Repeated Product ID.')
        if (state[ref] === 'done') throw Error('Previously imported ID. Check Admin before changing this row.')
        const ids = fileIds_(cells)
        if (item.status === 'SYNCING' || item.error) {
          if (retries >= MAX_RETRIES) throw Error('Retry limit reached. Check Admin and photo links.')
          retries++
        }
        const job = state[ref] ? JSON.parse(state[ref]) : { id: Utilities.getUuid(), ids, photos: [] }
        if (JSON.stringify(ids) !== JSON.stringify(job.ids)) throw Error('Check changed photo links.')
        const request = { row: cells, id: job.id, photos: job.photos }
        if (!preview) mark_(item, 'SYNCING', '', retries)
        permanent = false
        const result = send_(key, { ...request, action: 'check' })
        if (result.existing) {
          permanent = true
          throw Error('Product ID already exists in Admin. Verify the existing record.')
        }
        if (result.confirmed === true) {
          if (!preview) {
            mark_(item, 'SYNCED', '', retries)
            store.setProperty(ref, 'done')
          }
          report.push('Row ' + line + ' already imported.')
          continue
        }
        if (result.ready !== true) throw Error('Admin did not confirm readiness.')
        const files = ids.map(file => image_(file, cells[0]))
        if (!preview) {
          store.setProperty(ref, JSON.stringify(job))
          for (let n = job.photos.length; n < files.length; n++) {
            job.photos.push(upload_(key, files[n]))
            store.setProperty(ref, JSON.stringify(job))
          }
          const saved = send_(key, { ...request, action: 'finish' })
          if (saved.confirmed !== true) throw Error('Draft not confirmed.')
          mark_(item, 'SYNCED', '', retries)
          store.setProperty(ref, 'done')
        }
        success++
        report.push('Row ' + line + ' / INR ' + result.price +
          (result.issues.length ? ' / Review ' + result.issues.join(', ') : ''))
      } catch (error) {
        failed++
        // Keep raw network exceptions, tokens and formula-like values out of the sheet.
        const message = /^(ACS Admin HTTP |Repeated Product ID|Complete Product|Previously imported|Product ID already|Check |Expected |Image must|Retry limit|Draft not confirmed|Waiting for )/.test(error.message)
          ? error.message.slice(0, 200) : 'Upload interrupted. Check Drive and Admin.'
        if (!preview && item.status !== 'SYNCED') {
          try {
            mark_(item, permanent || retries >= MAX_RETRIES ? 'ERROR' : 'READY', message, retries)
          } catch {
            report.push('Row ' + line + ' changed or could not be updated.')
          }
        }
        report.push('Row ' + line + ' / ' + message)
      }
    }
    const message = (preview ? 'Ready ' : 'Drafts saved ') + success + '. Errors ' + failed + '.'
    console.log(message, report)
    return [message, ...report.slice(0, 12)].join('\n')
  } finally {
    lock.releaseLock()
  }
}
