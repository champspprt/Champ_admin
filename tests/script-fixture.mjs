// Local stand-ins for Apps Script services. No Google account or network required.
import { readFileSync } from 'node:fs'
import { createHmac, randomUUID } from 'node:crypto'
import vm from 'node:vm'
export default function fixture(secret) {
  const iterator = (items) => ({ hasNext: () => !!items.length, next: () => items.shift() })
  const email = 'owner@example.test'
  const owner = { getEmail: () => email }
  const privateFile = {
    getOwner: () => owner,
    getSharingAccess: () => 1,
    getViewers: () => [],
    getEditors: () => [],
    isTrashed: () => false,
  }
  const props = { ROOT_ID: 'root', SHEET_ID: 'sheet', ACS_SCRIPT_SECRET: secret }
  const store = {
    getProperties: () => props,
    getProperty: (k) => props[k],
    setProperties: (o) => Object.assign(props, o),
    setProperty: (k, v) => (props[k] = v),
    deleteProperty: (k) => delete props[k],
  }
  const rows = [['Product ID', 'Edit Image', 'Extra Images', 'Voice', 'Status']]
  const tab = {
    getLastRow: () => rows.length,
    appendRow: (r) => rows.push([...r]),
    getRange: (r, c, h, w) => ({
      getValues: () => rows.slice(r - 1, r - 1 + h).map(row => row.slice(c - 1, c - 1 + w)),
      createTextFinder: (value) => ({
        matchEntireCell() {
          return this
        },
        matchCase() {
          return this
        },
        findAll: () =>
          rows.flatMap((row, i) => (row[0] === value ? [{ getRow: () => i + 1 }] : [])),
      }),
    }),
  }
  const files = new Map(),
    pending = new Map(),
    folders = new Map()
  const root = {
    ...privateFile,
    getId: () => props.ROOT_ID,
    getName: () => 'ACS Product Uploads',
    getFoldersByName: (name) => iterator(folders.has(name) ? [folders.get(name)] : []),
    createFolder: (name, id) => {
      const folder = {
        ...privateFile,
        getId: () => id,
        getFilesByName: (n) =>
          iterator([...files.values()].filter((f) => f.parents[0] === id && f.name === n)),
      }
      folders.set(name, folder)
      return folder
    },
  }
  const book = { toast: () => {}, getSheetByName: () => tab, getId: () => props.SHEET_ID }
  const services = {
    SpreadsheetApp: { getActiveSpreadsheet: () => book, openById: () => book, flush: () => {} },
    PropertiesService: { getScriptProperties: () => store },
    DriveApp: {
      Access: { PRIVATE: 1 },
      getFileById: () => ({ ...privateFile, getParents: () => iterator([root]) }),
      getFolderById: id => id === props.ROOT_ID ? root : [...folders.values()].find(f => f.getId() === id),
    },
    Session: { getEffectiveUser: () => owner },
    Utilities: {
      getUuid: randomUUID,
      Charset: { UTF_8: 'utf8' },
      computeHmacSha256Signature: (s, k) => createHmac('sha256', k).update(s).digest(),
      base64Encode: (b) => b.toString('base64'),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    ContentService: {
      MimeType: { JSON: 1 },
      createTextOutput: (s) => ({ setMimeType: () => JSON.parse(s) }),
    },
    Drive: {
      Files: {
        get: () => root,
        create: ({id, name}) => {
          root.createFolder(name, id)
          return { id }
        },
        generateIds: ({ count }) => ({ ids: Array.from({ length: count }, () => randomUUID()) }),
      },
    },
    ScriptApp: { getOAuthToken: () => 'fixture' },
    UrlFetchApp: {
      fetchAll: (requests) =>
        requests.map((req) => {
          const meta = JSON.parse(req.payload)
          pending.set(meta.id, meta)
          return {
            getHeaders: () => ({
              Location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=' + meta.id,
            }),
            getResponseCode: () => 200,
          }
        }),
    },
  }
  vm.runInNewContext(readFileSync(import.meta.dirname + '/../apps-script/Code.gs', 'utf8'), services)
  services.setup()
  function put(id, size) {
    const f = pending.get(id)
    files.set(id, {
      ...privateFile,
      ...f,
      getSize: () => size,
      getMimeType: () => f.mimeType,
      getId: () => id,
    })
  }
  function post(contents) {
    return services.doPost({ postData: { contents } })
  }
  function send(data) {
    const payload = JSON.stringify({ time: Date.now(), ...data })
    return post(
      JSON.stringify({
        payload,
        signature: createHmac('sha256', secret).update(payload).digest('base64'),
      }),
    )
  }
  return { post, send, put, files, rows, folders, props, pending, root, services }
}
