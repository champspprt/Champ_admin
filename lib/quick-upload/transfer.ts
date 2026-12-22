import type { Job, Receipt } from './queue'

export type Monitor = {
  send: (url: string, init: RequestInit, index: number, offset?: number) => Promise<Response>
  accepted: (index: number, bytes: number) => void
}

export type Progress = {
  code: string
  files: { label: string; percent: number }[]
  retry?: { message: string; number: number; at: number; now: () => void }
}

export const delays = [3000, 8000, 20000, 45000]

// XHR exposes real upload bytes. The last percent waits for the server to
// acknowledge each file, including the final chunk of a resumable transfer.
function upload(url: string, init: RequestInit, report: (fraction: number) => void) {
  return new Promise<Response>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total) report(event.loaded / event.total)
    }
    xhr.open(init.method || 'POST', url)
    xhr.timeout = url.startsWith('/') ? 65000 : 120000
    new Headers(init.headers).forEach((value, key) => xhr.setRequestHeader(key, value))
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(new TypeError('Upload interrupted.'))
    xhr.onload = () => {
      if (!xhr.status) return reject(new TypeError('No upload response.'))
      resolve(new Response([204, 205, 304].includes(xhr.status) ? null : xhr.responseText,
        { status: xhr.status }))
    }
    xhr.send(init.body as Blob)
  })
}

function waitForRetry(delay: number, signal: AbortSignal, notify: (now: () => void) => void) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer)
      window.removeEventListener('online', resume)
      signal.removeEventListener('abort', cancel)
    }
    const resume = () => {
      if (!navigator.onLine) return
      cleanup()
      resolve()
    }
    const cancel = () => {
      cleanup()
      reject(new DOMException('Upload paused.', 'AbortError'))
    }
    const timer = window.setTimeout(resume, delay)
    window.addEventListener('online', resume)
    signal.addEventListener('abort', cancel)
    notify(resume)
    if (signal.aborted) cancel()
  })
}

export type Transfer = (
  job: Job,
  checkpoint: (job: Job) => Promise<void>,
  monitor: Monitor,
) => Promise<Receipt>

export async function transferWithRetry(
  original: Job, send: Transfer, checkpoint: (job: Job) => Promise<void>,
  render: (state: Progress) => void, retryable: (error: unknown) => boolean, signal: AbortSignal,
) {
  let job = original
  const media = [...job.photos, ...(job.voice ? [job.voice] : [])]
  const save = async (next: Job) => {
    await checkpoint(next)
    job = next
  }
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    const files = media.map((_, i) => ({
      label: i < job.photos.length ? 'Photo ' + (i + 1) : 'Voice note', percent: 0,
    }))
    const show = (retry?: Progress['retry']) => render({ code: job.code, files: [...files], retry })
    function update(index: number, bytes: number, limit: number) {
      const percent = Math.min(limit, Math.floor(100 * bytes / media[index].size))
      if (percent <= files[index].percent) return
      files[index] = { ...files[index], percent }
      show()
    }
    show()
    try {
      // Reopen the batch with its latest checkpoint. Never replay a stale PUT
      // or append a row without checking for a previously acknowledged write.
      return await send(job, save, {
        send(url, init, index, offset = 0) {
          const size = Math.min((init.body as Blob).size, media[index].size - offset)
          return upload(url, init, fraction => update(index, offset + fraction * size, 99))
        },
        accepted: (index, bytes) => update(index, bytes, 100),
      })
    } catch (error) {
      if (attempt >= delays.length || !retryable(error) || signal.aborted) throw error
      const delay = delays[attempt]
      const message = error instanceof Error ? error.message : 'Connection interrupted.'
      await waitForRetry(delay, signal, now => show({
        message, number: attempt + 1, at: Date.now() + delay, now,
      }))
    }
  }
}
