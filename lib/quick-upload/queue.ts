export type Destination = { root: string; sheet: string; account: string }
export type Receipt = { main: string; extras: string[]; audio: string; folder: string }
type Media = Pick<File, 'name' | 'type' | 'size' | 'lastModified'>
export type QueueItem = {
  code: string
  created: number
  photos: Media[]
  voice?: Media
  target?: Destination
  ids?: string[]
  saved?: Receipt
  error?: string
}
export type Job = Omit<QueueItem, 'photos' | 'voice'> & { photos: File[]; voice?: File }

export function openQueue(owner: string, onBlocked?: () => void) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('acs-capture-' + owner, 2)
    req.onupgradeneeded = (event) => {
      // Leave v1 records untouched until the corresponding job is resumed.
      if (!event.oldVersion) req.result.createObjectStore('jobs', { keyPath: 'code' })
      req.result.createObjectStore('media')
    }
    // Version upgrades can also block briefly while the previous page closes.
    req.onblocked = () => onBlocked?.()
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close()
      resolve(req.result)
    }
    req.onerror = () => reject(req.error)
  })
}

export function queued(db: IDBDatabase): Promise<QueueItem[]> {
  return new Promise((resolve, reject) => {
    const req = db.transaction('jobs').objectStore('jobs').getAll()
    req.onsuccess = () => resolve(req.result.sort((a, b) => a.created - b.created))
    req.onerror = () => reject(req.error)
  })
}

function metadata({ name, type, size, lastModified }: Media): Media {
  return { name, type, size, lastModified }
}

function write(db: IDBDatabase, operation: (tx: IDBTransaction) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['jobs', 'media'], 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error || new Error('Could not save on this device'))
    try {
      operation(tx)
    } catch (error) {
      tx.abort()
      reject(error)
    }
  })
}

// Safari can reject IDB writes containing File or Blob, especially on a second
// write of a file read from IDB. Read bytes before opening the transaction.
export async function enqueue(db: IDBDatabase, job: Job, migrate = false): Promise<QueueItem> {
  const row = { ...job, photos: job.photos.map(metadata), voice: job.voice && metadata(job.voice) }
  const buffers: ArrayBuffer[] = []
  for (const file of [...job.photos, ...(job.voice ? [job.voice] : [])]) {
    const bytes = await file.arrayBuffer()
    if (!bytes.byteLength || bytes.byteLength !== file.size) throw Error('Incomplete local file.')
    buffers.push(bytes)
  }
  await write(db, (tx) => {
    const jobs = tx.objectStore('jobs')
    if (migrate) jobs.put(row)
    else jobs.add(row)
    const media = tx.objectStore('media')
    buffers.forEach((bytes, index) => media.add(bytes, [job.code, index]))
  })
  return row
}

// Only load bytes for the one product being sent, never the entire offline queue.
export async function readJob(db: IDBDatabase, code: string): Promise<Job | undefined> {
  const row = await new Promise<QueueItem | undefined>((resolve, reject) => {
    const request = db.transaction('jobs').objectStore('jobs').get(code)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  if (!row) return
  if (row.saved) return { ...row, photos: [], voice: undefined }
  if (row.photos[0] instanceof Blob) {
    await enqueue(db, row as Job, true)
    // Reload the committed bytes rather than relying on temporary Safari file handles.
    return readJob(db, code)
  }
  const media = db.transaction('media').objectStore('media')
  const files = await Promise.all([...row.photos, ...(row.voice ? [row.voice] : [])].map(
    (meta, index) => new Promise<File>((resolve, reject) => {
      const request = media.get([code, index])
      request.onsuccess = () => {
        const bytes = request.result
        if (!(bytes instanceof ArrayBuffer) || bytes.byteLength !== meta.size)
          return reject(Error('Missing local media. Keep this item and check the original files.'))
        resolve(new File([bytes], meta.name, { type: meta.type, lastModified: meta.lastModified }))
      }
      request.onerror = () => reject(request.error)
    }),
  ))
  const voice = row.voice ? files.pop() : undefined
  return { ...row, photos: files, voice, error: undefined }
}

// Checkpoints contain only metadata. Delete the bytes atomically with the
// confirmed receipt, or on explicit removal, never on a failed transfer.
export async function persist(db: IDBDatabase, job: Job): Promise<QueueItem> {
  const row = { ...job, photos: job.photos.map(metadata), voice: job.voice && metadata(job.voice) }
  await write(db, tx => {
    if (job.saved) clearMedia(tx, job.code)
    tx.objectStore('jobs').put(row)
  })
  return row
}

function clearMedia(tx: IDBTransaction, code: string) {
  tx.objectStore('media').delete(IDBKeyRange.bound([code, 0], [code, Number.MAX_SAFE_INTEGER]))
}

export function removeJob(db: IDBDatabase, code: string) {
  return write(db, tx => {
    clearMedia(tx, code)
    tx.objectStore('jobs').delete(code)
  })
}
