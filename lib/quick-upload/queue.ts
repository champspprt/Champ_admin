export type Destination = { root: string; sheet: string; account: string }
export type Receipt = { main: string; extras: string[]; audio: string; folder: string }
export type Job = {
  code: string
  created: number
  photos: File[]
  voice?: File
  privateUpload?: boolean
  target?: Destination
  ids?: string[]
  saved?: Receipt
  error?: string
}

export function openQueue(owner: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('acs-capture-' + owner, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('jobs', { keyPath: 'code' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function queued(db: IDBDatabase): Promise<Job[]> {
  return new Promise((resolve, reject) => {
    const req = db.transaction('jobs').objectStore('jobs').getAll()
    req.onsuccess = () => resolve(req.result.sort((a, b) => a.created - b.created))
    req.onerror = () => reject(req.error)
  })
}

// Resolve only after the browser has committed the media, before clearing the form.
export function persist(db: IDBDatabase, job: Job, remove = false): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('jobs', 'readwrite')
    const store = tx.objectStore('jobs')
    if (remove) store.delete(job.code)
    else store.put(job)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error || new Error('Could not save on this device'))
  })
}
