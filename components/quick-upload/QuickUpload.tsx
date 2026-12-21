'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Cloud,
  CloudCheck,
  FileSpreadsheet,
  FolderOpen,
  RotateCw,
  Sparkles,
  Trash2,
  WifiOff,
} from 'lucide-react'
import { toast } from 'sonner'
import Capture from './Capture'
import OwnerSettings, { type OwnerSettingsProps } from './OwnerSettings'
import { OwnerUnavailable, ownerDestination, relaySync } from '@/lib/quick-upload/relay'
import { authorize, directDestination, GoogleError, syncJob } from '@/lib/quick-upload/google'
import { geminiPrompt } from '@/lib/quick-upload/handoff'
import { enqueue, openQueue, persist, queued, readJob, removeJob, type Destination, type Job, type QueueItem } from '@/lib/quick-upload/queue'

type Props = {
  setupIssue: string
  settings: OwnerSettingsProps | null
  owner: string
}
const explain = (e: unknown) => (e instanceof Error ? e.message : 'Please try again.')
const link = 'inline-flex items-center gap-1.5 font-semibold underline underline-offset-4 text-xs'
const panel = 'min-w-0 border border-border rounded-2xl p-4 sm:p-6'

export default function QuickUpload({ setupIssue, settings, owner }: Props) {
  const [managing, setManaging] = useState(false)
  const shared = !setupIssue && !managing
  const [db, setDb] = useState<IDBDatabase>()
  const [jobs, setJobs] = useState<QueueItem[]>([])
  const [target, setTarget] = useState<Destination>()
  // Access stays in this tab only. Never include it in a job, receipt or storage.
  const [directToken, setDirectToken] = useState('')
  const [unavailable, setUnavailable] = useState('')
  const [problem, setProblem] = useState('')
  const [active, setActive] = useState('')
  const [online, setOnline] = useState(true)
  const [prompt, setPrompt] = useState('')
  const running = useRef(false)
  const pending = jobs.filter((j) => !j.saved)
  const updateList = useCallback((job: QueueItem) => {
    setJobs((prev) =>
      [...prev.filter((j) => j.code !== job.code), job].sort((a, b) => a.created - b.created),
    )
  }, [])

  useEffect(() => {
    let connection: IDBDatabase | undefined
    let disposed = false
    const status = () => setOnline(navigator.onLine)
    status()
    window.addEventListener('online', status)
    window.addEventListener('offline', status)
    openQueue(owner, () => {
      if (!disposed) setProblem('Close other Quick Upload tabs to resume. Keep your browser data.')
    })
      .then(async (store) => {
        if (disposed) {
          store.close()
          return
        }
        connection = store
        const rows = await queued(store)
        if (!disposed) {
          setProblem('')
          setJobs(rows)
          setDb(store)
        }
      })
      .catch((error) => setProblem(explain(error)))
    return () => {
      disposed = true
      window.removeEventListener('online', status)
      window.removeEventListener('offline', status)
      connection?.close()
    }
  }, [owner])

  const [check, setCheck] = useState(0)
  useEffect(() => {
    if (!shared || !db || !online || target) return
    let current = true
    ownerDestination()
      .then((destination) => {
        if (!current) return
        setUnavailable('')
        setTarget(destination)
      })
      .catch((error) => {
        if (current) setUnavailable(explain(error))
      })
    return () => {
      current = false
    }
  }, [shared, db, online, target, check])

  // A different device may finish the owner setup while captures are queued.
  useEffect(() => {
    if (!shared || !unavailable || !online || target) return
    const recheck = () => {
      if (!document.hidden) setCheck((n) => n + 1)
    }
    document.addEventListener('visibilitychange', recheck)
    const timer = window.setInterval(recheck, 60000)
    return () => {
      document.removeEventListener('visibilitychange', recheck)
      window.clearInterval(timer)
    }
  }, [shared, unavailable, online, target])

  async function startDirect() {
    if (!settings?.deviceOnly || !settings.directIds || !db || running.current) return
    const token = await authorize(settings.clientId)
    const destination = await directDestination(token, settings.directIds, await queued(db))
    if (!confirm('Upload to the existing Drive folder and ACS Uploads sheet for ' +
        destination.account + ' from this tab?')) return
    setDirectToken(token)
    setTarget(destination)
    setManaging(false)
    setUnavailable('')
  }

  async function add(photos: File[], voice?: File) {
    if (!db) throw new Error('Storage unavailable')
    const created = Date.now()
    const code =
      'ACS-' +
      created.toString(36).toUpperCase() +
      '-' +
      crypto.randomUUID().slice(0, 6).toUpperCase()
    updateList(await enqueue(db, { code, created, photos, voice, target }))
    toast.success('Queued on this device · ' + code)
  }

  useEffect(() => {
    if (managing || !online || !db || !target || running.current || active) return
    const candidate = jobs.find((j) => !j.saved && !j.error)
    if (!candidate) return
    running.current = true
    const run = async () => {
      setActive(candidate.code)
      let item: Job | undefined
      try {
        const latest = await readJob(db, candidate.code)
        if (!latest || latest.saved) {
          setJobs((prev) =>
            latest
              ? prev.map((j) => (j.code === latest.code ? latest : j))
              : prev.filter((j) => j.code !== candidate.code),
          )
          return
        }
        item = latest
        const checkpoint = async (partial: Job) => {
          item = partial
          updateList(await persist(db, partial))
        }
        const saved = directToken
          ? await syncJob(directToken, target, item, checkpoint)
          : await relaySync(target, item, checkpoint)
        updateList(await persist(db, { code: item.code, created: item.created, photos: [], saved, target }))
      } catch (e) {
        if (!item) throw e
        if (directToken && e instanceof GoogleError && e.status === 401) {
          setDirectToken('')
          setTarget(undefined)
          setUnavailable('Direct access expired. Open Owner settings to continue.')
          return
        }
        if (e instanceof OwnerUnavailable) {
          setTarget(undefined)
          setUnavailable(explain(e))
          // Keep the media and reserved IDs ready for automatic resume after owner repair.
          return
        }
        const failed = {
          ...item,
          error: e instanceof TypeError && directToken
            ? 'Could not reach Google. Check your connection, then retry this item.'
            : explain(e),
        }
        if (navigator.onLine) updateList(await persist(db, failed))
        else setOnline(false)
      }
    }
    const transfer = navigator.locks ? navigator.locks.request('acs-' + owner, run) : run()
    transfer
      .catch((e) => {
        // A failed local write must not cause an endless automatic retry.
        setJobs(prev => prev.map(j => j.code === candidate.code
          ? { ...j, error: 'Local storage error. Keep this item, free some space and retry. ' + explain(e) }
          : j))
      })
      .finally(() => {
        running.current = false
        setActive('')
      })
  }, [jobs, db, active, target, online, owner, updateList, directToken, managing])

  async function remove(item: QueueItem) {
    if (
      !db ||
      active === item.code ||
      !confirm(
        'Remove ' +
          item.code +
          ' from this browser? Any unsynced media will be lost. Google files will stay unchanged.',
      )
    )
      return
    try {
      await removeJob(db, item.code)
      setJobs((prev) => prev.filter((j) => j.code !== item.code))
    } catch (e) {
      setProblem(explain(e))
    }
  }

  async function copy(item: QueueItem) {
    const text = geminiPrompt(item)
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Paste the copied prompt into Gemini.')
    } catch {
      setPrompt(text)
    }
  }

  return (
    <div className="mx-auto max-w-[1060px]">
      <div className="flex items-center justify-between gap-2 mb-5">
        <h1 className="text-3xl md:text-4xl font-bold tracking-tight">Quick upload</h1>
        <span className="rounded-full px-3 py-2 bg-secondary flex gap-1.5 items-center text-xs font-semibold">
          {!online ? (
            <WifiOff size={15} />
          ) : target ? (
            <CloudCheck size={16} />
          ) : (
            <Cloud size={16} />
          )}
          {!online ? 'Offline' : target ? 'Connected' : 'On device'}
        </span>
      </div>
      {problem && (
        <p role="alert" className="mb-4 rounded-xl border border-red-400 p-3 text-sm">
          {problem}
        </p>
      )}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.25fr_1fr] items-start">
        <div className={panel}>
          {db ? <Capture add={add} /> : <p>Opening device storage…</p>}
          <p className="text-xs text-foreground/65 mt-3 leading-5">
            {target && online
              ? 'Keep this page open until Drive and the spreadsheet both confirm the upload.'
              : 'Next queues on this device until Drive and Sheets are ready.'}{' '}
            Nothing is published to the shop.
          </p>
        </div>
        <div className="space-y-4 min-w-0">
          <section className={panel + ' text-sm space-y-3'}>
            {managing && settings ? (
              <OwnerSettings
                {...settings}
                onDirect={settings.deviceOnly && settings.directIds && db ? startDirect : undefined}
                onClose={() => {
                  setManaging(false)
                  setCheck((n) => n + 1)
                }}
              />
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <Cloud size={19} />
                  <h3 className="font-bold text-base">Drive &amp; Sheets</h3>
                </div>
                {!shared ? (
                  <p role="alert">{setupIssue} Items stay on this device.</p>
                ) : target ? (
                  <>
                    <p>
                      {directToken
                        ? 'Direct upload is on for this tab. Keep it open until all items are saved.'
                        : 'Automatic sync is on. Next product saves photos and voice to Drive and adds one row to ACS Uploads.'}
                    </p>
                    <div className="flex gap-4">
                      <a
                        className={link}
                        target="_blank"
                        rel="noreferrer"
                        href={'https://drive.google.com/drive/folders/' + target.root}
                      >
                        <FolderOpen size={15} />
                        Folder
                      </a>
                      <a
                        className={link}
                        target="_blank"
                        rel="noreferrer"
                        href={'https://docs.google.com/spreadsheets/d/' + target.sheet + '/edit'}
                      >
                        <FileSpreadsheet size={15} />
                        Spreadsheet
                      </a>
                    </div>
                  </>
                ) : !online ? (
                  <p>Offline · Uploads will resume when you reconnect.</p>
                ) : unavailable ? (
                  <>
                    <p role="alert">{unavailable} Uploads stay queued on this device.</p>
                    <button
                      className="quick-control w-full bg-secondary"
                      disabled={!db}
                      onClick={() => {
                        setUnavailable('')
                        setCheck((n) => n + 1)
                      }}
                    >
                      Retry connection
                    </button>
                  </>
                ) : (
                  <p role="status">Checking the upload folder and spreadsheet…</p>
                )}
                {settings && (
                  <button
                    type="button"
                    className="quick-control w-full border border-border disabled:opacity-50"
                    disabled={!!active}
                    onClick={() => {
                      if (running.current) return
                      setDirectToken('')
                      setTarget(undefined)
                      setUnavailable('')
                      setManaging(true)
                    }}
                  >
                    {directToken ? 'End direct upload and open settings' : 'Owner settings'}
                  </button>
                )}
              </>
            )}
          </section>
          <section className={panel}>
            <div className="flex items-center justify-between">
              <h3 className="font-bold">This device</h3>
              <span className="text-xs text-foreground/65" aria-live="polite">
                {pending.length} pending · {jobs.length - pending.length} saved
              </span>
            </div>
            {!jobs.length && (
              <p className="text-sm text-foreground/65 mt-3">
                Your upload history will appear here.
              </p>
            )}
            <div className="max-h-[430px] overflow-auto">
              {[...jobs].reverse().map((j) => (
                <div key={j.code} className="border-t border-border pt-3 mt-3">
                  <div className="flex items-center gap-2 justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold break-all">{j.code}</p>
                      <p className="text-xs text-foreground/75 mt-1">
                        {j.saved
                          ? 'Saved to Drive & Sheets'
                          : active === j.code
                            ? 'Uploading…'
                            : j.error
                              ? 'Needs attention'
                              : 'Queued'}{' '}
                        · {j.saved ? 1 + j.saved.extras.length : j.photos.length} photo(s)
                        {j.saved?.audio || j.voice ? ' · Voice' : ''}
                      </p>
                    </div>
                    <button
                      aria-label={'Remove local record ' + j.code}
                      disabled={!!active}
                      className="p-2 text-foreground/60 disabled:opacity-30"
                      onClick={() => remove(j)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  {j.error && <p className="text-xs text-red-500 my-2 break-words">{j.error}</p>}
                  {j.error && !!db && target && (
                    <button
                      className={link}
                      onClick={() =>
                        updateList({ ...j, error: undefined })
                      }
                    >
                      <RotateCw size={14} />
                      Retry
                    </button>
                  )}
                  {j.saved && (
                    <div className="flex flex-wrap gap-3 mt-3">
                      <a className={link} target="_blank" rel="noreferrer" href={j.saved.folder}>
                        Files
                      </a>
                      <button className={link} onClick={() => copy(j)}>
                        <Sparkles size={13} />
                        Copy Gemini prompt
                      </button>
                      <a
                        className={link}
                        target="_blank"
                        rel="noreferrer"
                        href="https://gemini.google.com/app"
                      >
                        Open Gemini
                      </a>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {prompt && (
              <textarea
                aria-label="Gemini prompt"
                className="w-full border p-2 mt-3"
                rows={5}
                value={prompt}
                readOnly
                onFocus={(e) => e.target.select()}
              />
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
