// LEGACY PUBLIC IMAGES ONLY. For private catalog drafts use VercelCatalog.gs instead.
// Standalone private Apps Script. Keep secrets in Project Settings > Script properties.
// Set these two IDs or supply CATALOG_ID and UPLOAD_ROOT_ID as Script properties.
const CATALOG_ID = ''
const UPLOAD_ROOT_ID = ''
const HEADERS = [
  'Product ID', 'Main Image (Edited)', 'Extra Images', 'Product Name', 'Price (INR)',
  'Size', 'Category', 'Brand', 'Condition', 'Primary Color', 'Description',
]
const LIMIT = 5

function previewCatalog() {
  return runCatalog_(true)
}

function installCatalogSync() {
  // Validate configuration before replacing a trigger. Leave time for the first batch.
  const cfg = config_()
  readRows_(cfg)
  checkStorage_(cfg)
  api_(cfg, '/rest/v1/products?select=id&limit=1')
  stopCatalogSync()
  ScriptApp.newTrigger('syncCatalog').timeBased().everyMinutes(15).create()
  return syncCatalog()
}

function stopCatalogSync() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'syncCatalog') ScriptApp.deleteTrigger(trigger)
  })
}

function syncCatalog() {
  return runCatalog_(false)
}

function config_() {
  const props = PropertiesService.getScriptProperties()
  const get = name => (props.getProperty(name) || '').trim()
  const url = get('SUPABASE_URL').replace(/\/$/, '')
  const secret = get('SUPABASE_SECRET_KEY')
  const catalog = get('CATALOG_ID') || CATALOG_ID
  const root = get('UPLOAD_ROOT_ID') || UPLOAD_ROOT_ID
  const bucket = get('STORAGE_BUCKET') || 'product-images'
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url))
    throw Error('Set SUPABASE_URL to the project URL used by ACS Admin.')
  if (!/^sb_secret_[\w-]+$/.test(secret))
    throw Error('Set SUPABASE_SECRET_KEY to a dedicated Supabase secret key.')
  if (![catalog, root, bucket].every(s => /^[\w-]+$/.test(s)))
    throw Error('Check catalog, root and storage bucket IDs.')
  return { url, secret, catalog, root, bucket }
}

// Only send credentials to the configured Supabase project. Never log response bodies.
function api_(cfg, path, method, body, mime) {
  const headers = { apikey: cfg.secret }
  const options = {
    headers, method: method || 'get', followRedirects: false, muteHttpExceptions: true,
  }
  if (body !== undefined) {
    options.contentType = mime || 'application/json'
    options.payload = mime ? body : JSON.stringify(body)
    if (mime) headers['x-upsert'] = 'true'
    else headers.Prefer = 'return=minimal'
  }
  let response
  try {
    response = UrlFetchApp.fetch(cfg.url + path, options)
  } catch {
    throw Error('No response from Supabase. Retry on the next run.')
  }
  const status = response.getResponseCode()
  if (status < 200 || status >= 300) {
    const service = path.startsWith('/rest/') ? path.split('?')[0].split('/').pop() : 'storage'
    throw Error('Supabase ' + service + ' HTTP ' + status + '. Check project, key and permissions.')
  }
  if (!method) return JSON.parse(response.getContentText())
}

function checkStorage_(cfg) {
  const bucket = api_(cfg, '/storage/v1/bucket/' + cfg.bucket)
  if (!bucket || bucket.public !== true)
    throw Error('Check the ACS product image bucket. The shop requires public image URLs.')
}

function readRows_(cfg) {
  const file = DriveApp.getFileById(cfg.catalog)
  const owner = file.getOwner()
  if (!owner || !owner.getEmail() || owner.getEmail() !== Session.getEffectiveUser().getEmail() ||
      file.isTrashed() || file.getSharingAccess() !== DriveApp.Access.PRIVATE ||
      file.getEditors().some(u => u.getEmail() !== Session.getEffectiveUser().getEmail()))
    throw Error('Use your own private catalog with no other editors.')
  const sheet = SpreadsheetApp.openById(cfg.catalog).getSheetByName('Products')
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

function parseDraft_(row, brands, categories) {
  const [id, main, extra, name, raw, size, category, brand, state, color, description] = row
  if (!/^[\w-]{1,120}$/.test(id)) throw Error('Invalid Product ID.')
  if (!main) throw Error('Waiting for Main Image (Edited).')
  const ids = new Set()
  for (const link of [main, ...extra.split(/[\s,;]+/)].filter(Boolean)) {
    const match = link.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|(?:open|uc)\?id=)([\w-]+)(?:[/?&#]|$)/)
    if (!match) throw Error('Check image link.')
    ids.add(match[1])
  }
  if (ids.size > 12) throw Error('Too many images.')
  const warnings = []
  const lookup = (list, value, label) => {
    const item = list.find(x => x.name.trim().toLowerCase() === value.toLowerCase())
    if (!item) warnings.push(label)
    return item ? item.id : null
  }
  const amount = raw.replace(/^₹\s*/, '')
  const price = Number(amount.replace(/,/g, ''))
  const priced = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amount) && price > 0 && price < 100000000
  const condition = ['new', 'excellent', 'good', 'fair'].find(x => x === state.toLowerCase())
  if (!priced) warnings.push('price defaults to INR 999')
  if (!condition) warnings.push('condition defaults to Good')
  if (!name) warnings.push('name defaults to ID')
  if (!size) warnings.push('size')
  const product = {
    slug: 'catalog-' + id.toLowerCase(), title: name || id, price: priced ? price : 999,
    size: size || null, category_id: lookup(categories, category, 'category'),
    brand_id: lookup(brands, brand, 'brand'), condition: condition || 'good',
    color: color || null, description: description || null, status: 'draft',
  }
  return { product, warnings, files: Array.from(ids) }
}

function parent_(file) {
  const parents = file.getParents()
  if (!parents.hasNext()) throw Error('Missing parent folder.')
  const parent = parents.next()
  if (parents.hasNext() || parent.isTrashed()) throw Error('Check product folder.')
  return parent
}

// A row cannot point the sync at arbitrary files from the owner's Drive.
function image_(cfg, id, productId) {
  const file = DriveApp.getFileById(id)
  const folder = parent_(file)
  if (file.isTrashed() || folder.getName() !== productId || parent_(folder).getId() !== cfg.root)
    throw Error('Image must be inside the matching product folder in ACS Product Uploads.')
  const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.getMimeType()]
  if (!extension || !file.getSize() || file.getSize() > 30 * 1024 * 1024)
    throw Error('Expected JPEG, PNG or WebP up to 30 MB.')
  return { file, extension }
}

function existing_(cfg, slugs) {
  const found = new Map()
  for (let i = 0; i < slugs.length; i += 10) {
    const batch = slugs.slice(i, i + 10).join(',')
    const result = api_(cfg, '/rest/v1/products?select=id,slug,status&slug=in.(' + batch + ')')
    for (const item of result) found.set(item.slug, item)
  }
  return found
}

function verifyImages_(cfg, job) {
  const images = api_(cfg, '/rest/v1/product_images?select=r2_key,sort_order,is_primary&product_id=eq.' +
    job.id + '&order=sort_order.asc')
  if (!images.length) return false
  if (images.length !== job.paths.length || images.some((x, i) =>
      x.r2_key !== job.paths[i] || x.sort_order !== i || x.is_primary !== (i === 0)))
    throw Error('Existing images differ. Review this draft manually.')
  return true
}

function save_(cfg, plan, images, previous, key) {
  const { product, files } = plan
  const raw = cfg.journal.getProperty(key)
  // Journal the exact IDs before any writes. A timeout can occur after a successful POST.
  const job = raw ? JSON.parse(raw) : {
    id: Utilities.getUuid(), files, bucket: cfg.bucket,
    paths: images.map(image => 'products/' + Utilities.getUuid() + '.' + image.extension),
  }
  if (job.bucket !== cfg.bucket || JSON.stringify(files) !== JSON.stringify(job.files))
    throw Error('Source changed during retry. Review this draft manually.')
  if (previous && (previous.id !== job.id || previous.status !== 'draft'))
    throw Error('Another import or an admin changed this product. Review it manually.')
  if (!raw) cfg.journal.setProperty(key, JSON.stringify(job))
  if (!previous) {
    images.forEach((image, i) => {
      api_(cfg, '/storage/v1/object/' + cfg.bucket + '/' + job.paths[i],
        'post', image.file.getBlob(), image.file.getMimeType())
    })
    api_(cfg, '/rest/v1/products', 'post', { ...product, id: job.id })
  }
  if (!verifyImages_(cfg, job)) {
    const records = job.paths.map((path, i) => ({
      product_id: job.id, r2_key: path, sort_order: i, is_primary: i === 0,
      url: cfg.url + '/storage/v1/object/public/' + cfg.bucket + '/' + path,
    }))
    api_(cfg, '/rest/v1/product_images', 'post', records)
    if (!verifyImages_(cfg, job)) throw Error('Waiting for image confirmation.')
  }
  cfg.journal.setProperty(key, 'done')
}

function runCatalog_(preview) {
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(1000)) return 'Another sync is running.'
  try {
    const cfg = config_()
    const started = Date.now()
    const rows = readRows_(cfg)
    if (preview) checkStorage_(cfg)
    const counts = new Map()
    rows.forEach(({ cells }) => {
      const id = cells[0].toLowerCase()
      counts.set(id, (counts.get(id) || 0) + 1)
    })
    // Keep the journal separate from the owner's secret and project settings.
    const journal = PropertiesService.getUserProperties()
    cfg.journal = journal
    const prefix = cfg.url + '/' + cfg.catalog + '/'
    const state = journal.getProperties()
    const pending = rows.filter(({ cells }) => state[prefix + cells[0].toLowerCase()] !== 'done')
    if (!pending.length) {
      console.log('No new catalog rows.')
      return
    }
    if (!preview) checkStorage_(cfg)
    const slugs = pending.map(r => r.cells[0].toLowerCase()).filter(id => /^[\w-]{1,120}$/.test(id))
    const found = existing_(cfg, slugs.map(id => 'catalog-' + id))
    const brands = api_(cfg, '/rest/v1/brands?select=id,name')
    const categories = api_(cfg, '/rest/v1/categories?select=id,name')
    let attempted = 0, ready = 0, issues = 0
    const offset = Number(state['catalogCursor'] || 0) % pending.length
    for (let i = 0; i < pending.length; i++) {
      const position = (offset + i) % pending.length
      const { line, cells } = pending[position]
      const id = cells[0].toLowerCase()
      const key = prefix + id
      if (Date.now() - started > 240000 || (!preview && attempted >= LIMIT)) {
        if (!preview) cfg.journal.setProperty('catalogCursor', String(position))
        console.log('Batch limit reached. Remaining rows will be checked next time.')
        break
      }
      try {
        if (counts.get(id) > 1) throw Error('Repeated Product ID.')
        const previous = found.get('catalog-' + id)
        if (previous && !state[key]) {
          if (!preview) cfg.journal.setProperty(key, 'done')
          console.log('Row ' + line + ' already imported.')
          continue
        }
        const plan = parseDraft_(cells, brands, categories)
        attempted++
        const images = plan.files.map(file => image_(cfg, file, cells[0]))
        if (!preview) save_(cfg, plan, images, previous, key)
        ready++
        console.log('Row ' + line + (preview ? ' ready' : ' draft confirmed') +
          (plan.warnings.length ? '. Review ' + plan.warnings.join(', ') : ''))
      } catch (e) {
        issues++
        console.warn('Row ' + line + ' skipped. ' + e.message)
      }
    }
    console.log((preview ? 'Ready ' : 'Drafts confirmed ') + ready + '. Check ' + issues + ' rows.')
  } finally {
    lock.releaseLock()
  }
}
