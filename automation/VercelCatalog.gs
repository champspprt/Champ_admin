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
const LIMIT = 5


function onOpen() {
  SpreadsheetApp.getUi().createMenu('ACS Sync')
    .addItem('1. Create sync key', 'createSyncKey')
    .addItem('2. Preview only', 'previewCatalog')
    .addItem('3. Start every 15 minutes', 'installCatalogSync')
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
  const ui = SpreadsheetApp.getUi()
  const preview = runCatalog_(true)
  if (ui.alert(preview + '\nStart automatic draft imports?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return
  stopCatalogSync()
  ScriptApp.newTrigger('syncCatalog').timeBased().everyMinutes(15).create()
  ui.alert('Timer started. ' + syncCatalog())
}

function stopCatalogSync() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'syncCatalog') ScriptApp.deleteTrigger(t)
  })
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
  if (code !== 200) throw Error('ACS Admin HTTP ' + code + '. Check sync key, Blob store and server settings.')
  return JSON.parse(response.getContentText())
}

function readRows_() {
  const sheet = SpreadsheetApp.openById(CATALOG_ID).getSheetByName('Products')
  if (!sheet || !sheet.getLastRow()) throw Error('Missing Products tab or headers.')
  const data = sheet.getRange(1, 1, sheet.getLastRow(), Math.min(26, sheet.getLastColumn())).getValues()
  const header = data.shift().map(s => String(s).trim())
  const indexes = HEADERS.map(name => {
    const index = header.indexOf(name)
    if (index < 0 || index !== header.lastIndexOf(name)) throw Error('Check column ' + name)
    return index
  })
  return data.map((values, index) => ({
    line: index + 2,
    cells: indexes.map(i => String(values[i] == null ? '' : values[i]).trim()),
  })).filter(row => row.cells.some(Boolean))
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

function runCatalog_(preview) {
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(1000)) return 'Another sync is running.'
  try {
    owner_()
    const store = PropertiesService.getUserProperties()
    const key = store.getProperty('ACS_VERCEL_KEY')
    if (!key) throw Error('Create the sync key first.')
    const started = Date.now()
    const rows = readRows_()
    const counts = new Map()
    for (const { cells } of rows) {
      const id = cells[0].toLowerCase()
      counts.set(id, (counts.get(id) || 0) + 1)
    }
    const state = store.getProperties()
    const prefix = 'blob/' + CATALOG_ID + '/'
    const pending = rows.filter(r => state[prefix + r.cells[0].toLowerCase()] !== 'done')
    const offset = Number(state.blobCursor || 0) % Math.max(1, pending.length)
    let attempted = 0, success = 0, failed = 0
    const report = []
    for (let i = 0; i < pending.length; i++) {
      const pos = (offset + i) % pending.length
      const { cells, line } = pending[pos]
      const id = cells[0].toLowerCase()
      const ref = prefix + id
      if (Date.now() - started > 200000 || (!preview && attempted >= LIMIT)) {
        if (!preview) store.setProperty('blobCursor', String(pos))
        report.push('More rows next run.')
        break
      }
      try {
        if (counts.get(id) > 1) throw Error('Repeated Product ID.')
        const ids = fileIds_(cells)
        const job = state[ref] ? JSON.parse(state[ref]) : { id: Utilities.getUuid(), ids, photos: [] }
        if (JSON.stringify(ids) !== JSON.stringify(job.ids)) throw Error('Check changed photo links.')
        const request = { row: cells, id: job.id, photos: job.photos }
        const result = send_(key, { ...request, action: 'check' })
        if (result.existing || result.confirmed) {
          if (!preview) store.setProperty(ref, 'done')
          report.push('Row ' + line + ' already imported.')
          continue
        }
        if (!result.ready) throw Error('Admin did not confirm readiness.')
        attempted++
        const files = ids.map(file => image_(file, cells[0]))
        if (!preview) {
          store.setProperty(ref, JSON.stringify(job))
          for (let n = job.photos.length; n < files.length; n++) {
            job.photos.push(upload_(key, files[n]))
            store.setProperty(ref, JSON.stringify(job))
          }
          const saved = send_(key, { ...request, action: 'finish' })
          if (!saved.confirmed && !saved.existing) throw Error('Draft not confirmed.')
          store.setProperty(ref, 'done')
        }
        success++
        report.push('Row ' + line + ' / INR ' + result.price +
          (result.issues.length ? ' / Review ' + result.issues.join(', ') : ''))
      } catch (error) {
        failed++
        report.push('Row ' + line + ' / ' + error.message)
      }
    }
    const message = (preview ? 'Ready ' : 'Drafts saved ') + success + '. Errors ' + failed + '.'
    console.log(message, report)
    return [message, ...report.slice(0, 12)].join('\n')
  } finally {
    lock.releaseLock()
  }
}
