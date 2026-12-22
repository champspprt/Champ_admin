// Paste into Extensions > Apps Script in the PRIVATE ACS Product Database.
// Enable the Drive API v3 service, then run setup once as the owner.
function setup() {
  if (typeof Drive === 'undefined') throw Error('Add Drive API v3 under Services, then run setup again.')
  const book = SpreadsheetApp.getActiveSpreadsheet()
  if (!book) throw Error('Open Apps Script from the upload spreadsheet.')
  const file = DriveApp.getFileById(book.getId())
  const parents = file.getParents()
  const root = parents.hasNext() && parents.next()
  if (!root || parents.hasNext() || root.getName() !== 'ACS Product Uploads')
    throw Error('The upload spreadsheet must be inside ACS Product Uploads.')
  const settings = PropertiesService.getScriptProperties()
  if ((settings.getProperty('ROOT_ID') && settings.getProperty('ROOT_ID') !== root.getId()) ||
      (settings.getProperty('SHEET_ID') && settings.getProperty('SHEET_ID') !== book.getId()))
    throw Error('This deployment is already bound to a different folder or spreadsheet.')
  try {
    privateOwner_(file)
    privateOwner_(root)
  } catch {
    throw Error('Set both the upload folder and spreadsheet to Restricted, owner only.')
  }
  inbox_(book)
  // Check API access now, before accepting a product.
  Drive.Files.get(root.getId(), { fields: 'id' })
  settings.setProperties({
    ROOT_ID: root.getId(),
    SHEET_ID: book.getId(),
    ACS_SCRIPT_SECRET:
      settings.getProperty('ACS_SCRIPT_SECRET') || (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''),
  })
  book.toast('Ready. Copy ACS_SCRIPT_SECRET from Project Settings → Script properties.')
}

function privateOwner_(file) {
  const owner = file.getOwner()
  const email = Session.getEffectiveUser().getEmail()
  if (
    !owner ||
    !email ||
    owner.getEmail() !== email ||
    file.isTrashed() ||
    file.getSharingAccess() !== DriveApp.Access.PRIVATE ||
    file.getViewers().length ||
    file.getEditors().some((user) => user.getEmail() !== email)
  ) {
    throw Error('private')
  }
}

function inbox_(book) {
  const tab = book.getSheetByName('ACS Uploads')
  const header = ['Product ID', 'Edit Image', 'Extra Images', 'Voice', 'Status']
  if (
    !tab ||
    tab
      .getRange(1, 1, 1, 5)
      .getValues()[0]
      .some((v, i) => v !== header[i])
  )
    throw Error('headers')
  return tab
}

function result_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(
    ContentService.MimeType.JSON,
  )
}

// Only a signed, short-lived request from the admin server can reach Drive.
function doPost(e) {
  try {
    const config = PropertiesService.getScriptProperties().getProperties()
    const { payload, signature } = JSON.parse(e.postData.contents)
    if (!config.ACS_SCRIPT_SECRET || typeof payload !== 'string' || payload.length > 8192)
      return result_({ error: 'signature' })
    const expected = Utilities.base64Encode(
      Utilities.computeHmacSha256Signature(
        payload,
        config.ACS_SCRIPT_SECRET,
        Utilities.Charset.UTF_8,
      ),
    )
    if (typeof signature !== 'string' || signature.length !== expected.length)
      return result_({ error: 'signature' })
    let mismatch = 0
    for (let i = 0; i < expected.length; i++)
      mismatch |= signature.charCodeAt(i) ^ expected.charCodeAt(i)
    if (mismatch) return result_({ error: 'signature' })
    const request = JSON.parse(payload)
    if (!Number.isFinite(request.time) || Math.abs(Date.now() - request.time) > 120000)
      return result_({ error: 'signature' })
    const root = DriveApp.getFolderById(config.ROOT_ID)
    privateOwner_(root)
    privateOwner_(DriveApp.getFileById(config.SHEET_ID))
    const tab = inbox_(SpreadsheetApp.openById(config.SHEET_ID))
    const target = {
      root: config.ROOT_ID,
      sheet: config.SHEET_ID,
      account: Session.getEffectiveUser().getEmail(),
    }
    if (request.action === 'status') return result_({ target })
    if (request.action === 'tracking') {
      // Read only the configured private sheets. Never accept sheet IDs from the browser.
      const uploads = tab.getLastRow() > 1
        ? tab.getRange(2, 1, tab.getLastRow() - 1, 5).getValues()
          .filter(row => row[0]).map(row => ({
            code: String(row[0]).trim(), status: String(row[4]).trim(),
            photos: (row[1] ? 1 : 0) + String(row[2] || '').split(/[\s,;]+/).filter(Boolean).length,
            voice: Boolean(row[3]),
          }))
        : []
      const catalogId = config.ACS_CATALOG_SHEET_ID
      let catalog = null
      if (catalogId) {
        try {
          privateOwner_(DriveApp.getFileById(catalogId))
          const sheet = SpreadsheetApp.openById(catalogId).getSheetByName('Products')
          const rows = sheet.getRange(1, 1, sheet.getLastRow(), Math.min(sheet.getLastColumn(), 26)).getValues()
          const names = rows.shift().map(n => String(n).trim())
          const cols = ['Product ID', 'Product Name', 'Main Image (Edited)'].map(n => names.indexOf(n))
          if (cols.some(i => i < 0 || names.lastIndexOf(names[i]) !== i)) throw Error('headers')
          const [id, title, image] = cols
          catalog = rows.filter(row => row[id]).map(row => ({
            code: String(row[id]).trim(), title: String(row[title]).trim().slice(0, 200),
            cover: Boolean(String(row[image]).trim()),
          }))
        } catch {
          // An inaccessible catalog must not hide the independently verified upload list.
          return result_({ target, uploads, catalog: null, catalogError: true })
        }
      }
      return result_({ target, uploads, catalog })
    }
    if (
      request.sheet !== target.sheet ||
      request.root !== target.root ||
      !/^ACS-[A-Z0-9]+-[A-F0-9]{6}$/.test(request.code) ||
      !['reserve', 'begin', 'finish'].includes(request.action)
    )
      throw Error('destination')
    const count = request.files.length + 1
    if (count < 2 || count > 14) throw Error('conflict')
    if (request.action === 'reserve')
      return result_({ ids: Drive.Files.generateIds({ count, space: 'drive' }).ids })
    if (!Array.isArray(request.ids) || request.ids.length !== count ||
        new Set(request.ids).size !== count ||
        request.ids.some(id => !/^[\w-]{1,200}$/.test(id))) throw Error('conflict')
    const lock = LockService.getScriptLock()
    if (!lock.tryLock(20000)) throw Error('busy')
    try {
      return result_(process_(request, root, tab))
    } finally {
      lock.releaseLock()
    }
  } catch (error) {
    const safe = [
      'signature',
      'headers',
      'private',
      'destination',
      'busy',
      'conflict',
      'missing',
      'drive',
    ]
    return result_({ error: safe.includes(error.message) ? error.message : 'setup' })
  }
}

function unique_(it) {
  if (!it.hasNext()) return null
  const file = it.next()
  if (it.hasNext()) throw Error('conflict')
  return file
}

function matchesType_(a, b) {
  const aliases = { 'image/jpg': 'image/jpeg', 'audio/x-m4a': 'audio/mp4',
    'audio/m4a': 'audio/mp4', 'audio/x-wav': 'audio/wav' }
  return (aliases[a] || a) === (aliases[b] || b)
}

function process_({ code, action, files, ids }, root, tab) {
  const matches = tab
    .getRange(1, 1, tab.getLastRow(), 1)
    .createTextFinder(code)
    .matchEntireCell(true)
    .matchCase(true)
    .findAll()
  if (matches.length > 1) throw Error('conflict')
  let folder = unique_(root.getFoldersByName(code))
  if (!folder) {
    if (matches.length || action !== 'begin') throw Error('conflict')
    const created = Drive.Files.create({
      id: ids[0], name: code, mimeType: 'application/vnd.google-apps.folder', parents: [root.getId()]
    })
    if (created.id !== ids[0]) throw Error('conflict')
    folder = DriveApp.getFolderById(ids[0])
  }
  if (folder.getId() !== ids[0]) throw Error('conflict')
  privateOwner_(folder)
  const existing = files.map((meta, i) => {
    const f = unique_(folder.getFilesByName(meta.name))
    if (!f) return null
    privateOwner_(f)
    if (f.getId() !== ids[i + 1] || f.getSize() !== meta.size ||
        !matchesType_(f.getMimeType(), meta.type)) throw Error('conflict')
    return 'https://drive.google.com/file/d/' + f.getId() + '/view'
  })
  if (action === 'begin' && !matches.length) {
    return { sessions: start_(files, existing, folder, ids) }
  }
  if (existing.some((x) => !x)) throw Error('missing')
  const audio = files[files.length - 1].type.startsWith('audio/') ? existing.pop() : ''
  const [main, ...extras] = existing
  const values = [code, main, extras.join('\n'), audio]
  const row = matches.length ? matches[0].getRow() : tab.getLastRow() + 1
  if (!matches.length) {
    tab.appendRow(values.concat('NEW'))
    SpreadsheetApp.flush()
  }
  const actual = tab.getRange(row, 1, 1, 5).getValues()[0]
  if (!String(actual[4]).trim() || values.some((value, i) => value !== actual[i])) throw Error('conflict')
  if (action === 'begin') return { sessions: files.map(() => null) }
  return {
    saved: {
      main,
      extras,
      audio,
      folder: 'https://drive.google.com/drive/folders/' + folder.getId(),
    },
  }
}

// The phone persists Drive IDs before beginning a transfer, including across retries.
function start_(files, existing, folder, ids) {
  const token = ScriptApp.getOAuthToken()
  const requests = []
  files.forEach((f, i) => {
    if (existing[i]) return
    requests.push({
      url: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size',
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      followRedirects: false,
      headers: {
        Authorization: 'Bearer ' + token,
        'X-Upload-Content-Type': f.type,
        'X-Upload-Content-Length': String(f.size),
      },
      payload: JSON.stringify({
        id: ids[i + 1],
        name: f.name,
        mimeType: f.type,
        parents: [folder.getId()],
      }),
    })
  })
  const responses = requests.length ? UrlFetchApp.fetchAll(requests) : []
  return existing.map((link) => {
    if (link) return null
    const response = responses.shift()
    const h = response.getHeaders()
    const location = h.Location || h.location
    if (response.getResponseCode() !== 200 || !location) throw Error('drive')
    return location
  })
}
