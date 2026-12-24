'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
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
import SharedPipelineCard from './SharedPipelineCard'
import { delays, transferWithRetry, type Progress } from '@/lib/quick-upload/transfer'
import { Interrupted, OwnerUnavailable, ownerDestination, relaySync } from '@/lib/quick-upload/relay'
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

function TransferCard({ state, online }: { state: Progress; online: boolean }) {
  const { code, files, retry } = state
  const finished = files.every(file => file.percent === 100)
  const [time, setTime] = useState(Date.now)
  useEffect(() => {
    if (!retry || !online) return
    const timer = window.setInterval(() => setTime(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [retry, online])
  return (
    <section aria-label={'Upload progress ' + code} className="rounded-2xl bg-card border border-border p-4 mt-4 space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2 text-sm">
        <strong>{code}</strong>
        <span role="status" className="text-muted-foreground">
          {!online ? 'Offline · resumes on reconnect' : retry
            ? 'Retry ' + retry.number + ' of ' + delays.length + ' in ' +
              Math.max(0, Math.min(delays[retry.number - 1] / 1000, Math.ceil((retry.at - time) / 1000))) + 's'
            : finished ? 'Confirming Drive & Sheet…' : 'Uploading to Drive…'}
        </span>
      </div>
      <div className="grid sm:grid-cols-2 gap-x-6 gap-y-2">
        {files.map(({ label, percent }) => (
          <div key={label} className="flex items-center gap-3 text-xs">
            <span className="w-16">{label}</span>
            <div role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}
              className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
              <div className="h-full rounded-full bg-lime-600 dark:bg-lime-300" style={{ width: percent + '%' }} />
            </div>
            <span className="w-10 text-right tabular-nums">{percent}%</span>
          </div>
        ))}
      </div>
      {retry && <div className="flex flex-wrap gap-2 justify-between text-xs">
        <span>{retry.message}</span>
        <button className={link} disabled={!online} onClick={retry.now}>Retry upload</button>
      </div>}
    </section>
  )
}

export default function QuickUpload({ setupIssue, settings, owner }: Props) {
  const [managing, setManaging] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const shared = !setupIssue && !managing
  const [db, setDb] = useState<IDBDatabase | null>()
  // A rejected local transaction must not prevent an online transfer. Retain the
  // exact files and reserved IDs until the server confirms both destinations.
  const [inTab, setInTab] = useState<Job>()
  const [resumeOnConnect, setResumeOnConnect] = useState(false)
  const sending = useRef(false)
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
  const [progress, setProgress] = useState<Record<string, Progress>>({})
  const lifetime = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    return () => controller.abort()
  }, [])
  const transferJob = useCallback(async (
    destination: Destination, job: Job, checkpoint: (partial: Job) => Promise<void>,
  ) => {
    const signal = lifetime.current!.signal
    try {
      return await transferWithRetry(job,
        (current, save, monitor) => directToken
          ? syncJob(directToken, destination, current, save, monitor)
          : relaySync(destination, current, save, monitor),
        checkpoint,
        state => setProgress(prev => ({ ...prev, [job.code]: state })),
        error => error instanceof Interrupted || (!!directToken && (
          error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError') ||
          (error instanceof GoogleError && [408, 429, 500, 502, 503, 504].includes(error.status))
        )), signal,
      )
    } finally {
      setProgress(prev => {
        const copy = { ...prev }
        delete copy[job.code]
        return copy
      })
    }
  }, [directToken])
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
      .catch(() => {
        if (disposed) return
        setDb(null)
        setProblem('Local storage is unavailable. Only online uploads are possible. Keep this tab open.')
      })
    return () => {
      disposed = true
      window.removeEventListener('online', status)
      window.removeEventListener('offline', status)
      connection?.close()
    }
  }, [owner])

  const [check, setCheck] = useState(0)
  useEffect(() => {
    if (!shared || !online || target) return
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
  }, [shared, online, target, check])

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

  useEffect(() => {
    if (!inTab) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [inTab])

  async function add(photos: File[], voice?: File) {
    if (sending.current) throw Error('Upload in progress.')
    sending.current = true
    setResumeOnConnect(false)
    try {
      const created = Date.now()
      const job = inTab ?? {
        code: 'ACS-' + created.toString(36).toUpperCase() + '-' +
          crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0').slice(0, 6).toUpperCase(),
        created, photos, voice, target,
      }
      if (!inTab && db) {
        let row: QueueItem | undefined
        try {
          row = await enqueue(db, job)
        } catch (error) {
          // No fallback on an ID collision. Never associate different photos with that ID.
          if (error instanceof DOMException && error.name === 'ConstraintError')
            throw Error('Product ID already exists. Tap Next product to generate another.')
        }
        if (row) {
          updateList(row)
          toast.success('Queued on this device · ' + row.code)
          return
        }
      }
      if (!target && !shared)
        throw Error('Check Drive & Sheets setup. There is no offline copy. Keep this tab open.')
      setInTab(job)
      if (!online || !target) {
        setResumeOnConnect(true)
        throw Error('Waiting for a connection. This upload will start automatically when connected.')
      }
      const checkpoint = async (partial: Job) => setInTab(partial)
      const saved = await transferJob(target, job, checkpoint)
      const receipt = { code: job.code, created: job.created, photos: [], saved, target }
      // A failed local history write cannot undo a verified Drive + Sheet upload.
      if (db) await persist(db, receipt).catch(() => undefined)
      updateList(receipt)
      setInTab(undefined)
      toast.success('Saved to Drive & Sheets · ' + job.code)
    } finally {
      sending.current = false
    }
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
        const saved = await transferJob(target, item, checkpoint)
        updateList(await persist(db, { code: item.code, created: item.created, photos: [], saved, target }))
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return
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
  }, [jobs, db, active, target, online, owner, updateList, directToken, managing, transferJob])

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

  const hasAttention = !shared || !!unavailable || jobs.some((j) => !!j.error)
  const showMore = moreOpen || managing || !shared || !!unavailable

  // Live upload status metrics (uploaded vs pending vs overall %)
  const getJobPercent = (code: string, isSaved: boolean): number => {
    if (isSaved) return 100
    const state = progress[code]
    if (!state || !state.files.length) return 0
    const sum = state.files.reduce((acc, f) => acc + f.percent, 0)
    return Math.round(sum / state.files.length)
  }

  const allStatusItems: Array<{
    code: string
    saved: boolean
    error?: string
    photosCount: number
    hasVoice: boolean
    percent: number
    isActive: boolean
    isRetry: boolean
    raw?: QueueItem
  }> = [
    ...(inTab && !jobs.some((j) => j.code === inTab.code)
      ? [{
          code: inTab.code,
          saved: false,
          photosCount: inTab.photos.length,
          hasVoice: !!inTab.voice,
          percent: getJobPercent(inTab.code, false),
          isActive: true,
          isRetry: !!progress[inTab.code]?.retry,
        }]
      : []),
    ...[...jobs].reverse().map((j) => ({
      code: j.code,
      saved: !!j.saved,
      error: j.error,
      photosCount: j.saved ? 1 + j.saved.extras.length : j.photos.length,
      hasVoice: !!(j.saved?.audio || j.voice),
      percent: getJobPercent(j.code, !!j.saved),
      isActive: active === j.code || !!progress[j.code],
      isRetry: !!progress[j.code]?.retry,
      raw: j,
    })),
  ]

  const totalCount = allStatusItems.length
  const uploadedCount = allStatusItems.filter((i) => i.saved).length
  const failedCount = allStatusItems.filter((i) => !!i.error && !i.saved).length
  const pendingCount = totalCount - uploadedCount - failedCount
  const overallPercent = totalCount
    ? Math.round(allStatusItems.reduce((sum, i) => sum + i.percent, 0) / totalCount)
    : 0

  return (
    <div className="mx-auto max-w-[920px] acs-view-enter">
      {/* Minimal Header: title + status + More toggle */}
      <div className="flex items-center justify-between gap-2 mb-5">
        <h1 className="text-2xl sm:text-[32px] font-semibold tracking-tight">Quick upload</h1>
        <div className="flex items-center gap-2 shrink-0">
          <span className="rounded-full px-3 py-1.5 bg-secondary border border-border flex gap-1.5 items-center text-xs font-medium">
            {!online ? (
              <WifiOff size={14} />
            ) : target ? (
              <CloudCheck size={14} className="text-emerald-500" />
            ) : (
              <Cloud size={14} />
            )}
            <span className="hidden sm:inline">
              {!online ? 'Offline' : target ? 'Connected' : db === null ? 'Online only' : 'On device'}
            </span>
          </span>
          <button
            type="button"
            aria-expanded={showMore}
            onClick={() => setMoreOpen((v) => !v)}
            className="relative inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-border bg-card hover:bg-secondary text-xs font-medium transition-colors"
          >
            <span>More</span>
            <ChevronDown
              size={14}
              className={`transition-transform duration-150 ${showMore ? 'rotate-180' : ''}`}
            />
            {(hasAttention || pending.length > 0) && !showMore && (
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full bg-amber-500 absolute -top-0.5 -right-0.5"
              />
            )}
          </button>
        </div>
      </div>

      {problem && (
        <p role="alert" className="mb-4 rounded-xl border border-red-400 p-3 text-sm">
          {problem}
        </p>
      )}

      {/* Primary Focus: Capture + active upload progress only */}
      <div className="space-y-4">
        <div className={panel + ' bg-card'}>
          {db === undefined ? (
            <p className="text-sm text-muted-foreground">Opening device storage…</p>
          ) : (
            <Capture
              add={add}
              inTab={inTab?.code}
              resume={!!inTab && resumeOnConnect && online && !!target}
              onEdit={() => {
                if (confirm('Stop retrying ' + inTab?.code + '? Check Drive and Sheets before sending as a new product.'))
                  setInTab(undefined)
              }}
            />
          )}
          {Object.values(progress).map((state) => (
            <TransferCard key={state.code} state={state} online={online} />
          ))}
        </div>

        {/* Always-visible Uploaded / Pending / % Status Summary */}
        {totalCount > 0 && (
          <section
            aria-label="Upload status summary"
            className="rounded-2xl bg-card border border-border p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 flex-wrap font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span className="tabular-nums">{uploadedCount} uploaded</span>
                </span>
                <span className="text-muted-foreground">·</span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  <span className="tabular-nums">{pendingCount} pending</span>
                </span>
                {failedCount > 0 && (
                  <>
                    <span className="text-muted-foreground">·</span>
                    <span className="inline-flex items-center gap-1.5 text-red-500">
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                      <span className="tabular-nums">{failedCount} failed</span>
                    </span>
                  </>
                )}
              </div>
              <span className="font-semibold tabular-nums">{overallPercent}%</span>
            </div>

            <div
              role="progressbar"
              aria-label="Overall upload progress"
              aria-valuenow={overallPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-1.5 w-full rounded-full bg-secondary overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-[#cdf950] transition-[width] duration-300 ease-out"
                style={{ width: `${overallPercent}%` }}
              />
            </div>

            <div className="divide-y divide-border max-h-[260px] overflow-y-auto">
              {allStatusItems.map((item) => {
                const dotClass = item.saved
                  ? 'bg-emerald-500'
                  : item.error
                    ? 'bg-red-500'
                    : item.isActive
                      ? 'bg-amber-500 animate-pulse'
                      : 'bg-muted-foreground/60'
                const label = item.saved
                  ? 'Uploaded'
                  : item.error
                    ? 'Failed'
                    : item.isActive
                      ? !online
                        ? 'Offline'
                        : item.isRetry
                          ? 'Retrying'
                          : 'Uploading'
                      : 'Pending'
                return (
                  <div key={item.code} className="py-2.5 space-y-1.5 first:pt-1 last:pb-0">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`} />
                        <span className="font-medium truncate">{item.code}</span>
                        <span className="text-muted-foreground shrink-0 hidden sm:inline">
                          {item.photosCount} {item.photosCount === 1 ? 'photo' : 'photos'}
                          {item.hasVoice ? ' · Voice' : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.error && item.raw && !!db && target && (
                          <button
                            type="button"
                            onClick={() => updateList({ ...item.raw!, error: undefined })}
                            className="font-semibold underline underline-offset-2 text-foreground"
                          >
                            Retry
                          </button>
                        )}
                        <span className="text-muted-foreground tabular-nums">
                          {label} · {item.percent}%
                        </span>
                      </div>
                    </div>
                    {!item.saved && !item.error && item.isActive && (
                      <div className="h-1 w-full rounded-full bg-secondary overflow-hidden">
                        <div
                          className="h-full rounded-full bg-amber-500 transition-[width] duration-200 ease-out"
                          style={{ width: `${item.percent}%` }}
                        />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* Shared cross-device pipeline feed (Phone A, Phone B & Laptop) */}
        <SharedPipelineCard refreshSignal={uploadedCount} />

        {/* Secondary Details tucked cleanly inside "More" */}
        {showMore && (
          <div className="space-y-4 acs-view-enter">
            <div className="flex items-center justify-between px-1">
              <a href="/admin/tracking" target="_blank" rel="noreferrer" className={link}>
                Product tracking ↗
              </a>
              <span className="text-xs text-muted-foreground">
                {pending.length + (inTab ? 1 : 0)} pending · {jobs.length - pending.length} saved
              </span>
            </div>

            <section className={panel + ' bg-card text-sm space-y-3'}>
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
                    <Cloud size={18} />
                    <h3 className="font-semibold text-sm">Drive &amp; Sheets</h3>
                  </div>
                  {!shared ? (
                    <p role="alert">{setupIssue} Items stay on this device.</p>
                  ) : target && online ? (
                    <>
                      <p className="text-muted-foreground text-xs leading-5">
                        {directToken
                          ? 'Direct upload is on for this tab. Keep it open until all items are saved.'
                          : 'Automatic sync is on. Photos and voice save to Drive and add one row to ACS Uploads.'}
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
                    <p className="text-xs text-muted-foreground">
                      Offline · {db && !inTab ? 'Queued uploads resume when you reconnect.' : 'Keep this tab open until you reconnect.'}
                    </p>
                  ) : unavailable ? (
                    <>
                      <p role="alert">
                        {unavailable} {db && !inTab ? 'Uploads stay queued on this device.' : 'Keep this tab open.'}
                      </p>
                      <button
                        className="quick-control w-full bg-secondary"
                        disabled={db === undefined}
                        onClick={() => {
                          setUnavailable('')
                          setCheck((n) => n + 1)
                        }}
                      >
                        Retry connection
                      </button>
                    </>
                  ) : (
                    <p role="status" className="text-xs text-muted-foreground">
                      Checking the upload folder and spreadsheet…
                    </p>
                  )}
                  {settings && (
                    <button
                      type="button"
                      className="quick-control w-full border border-border disabled:opacity-50"
                      disabled={!!active || !!inTab}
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

            <section className={panel + ' bg-card'}>
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-sm">This device</h3>
                <span className="text-xs text-muted-foreground" aria-live="polite">
                  {pending.length + (inTab ? 1 : 0)} pending · {jobs.length - pending.length} saved
                </span>
              </div>
              {!jobs.length && !inTab && (
                <p className="text-xs text-muted-foreground mt-3">
                  Your upload history will appear here.
                </p>
              )}
              <div className="max-h-[430px] overflow-auto">
                {[...jobs].reverse().map((j) => (
                  <div key={j.code} className="border-t border-border pt-3 mt-3">
                    <div className="flex items-center gap-2 justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold break-all">{j.code}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {j.saved
                            ? 'Saved to Drive & Sheets'
                            : active === j.code
                              ? !online ? 'Paused offline' : progress[j.code]?.retry ? 'Waiting to retry' : 'Uploading…'
                              : j.error
                                ? 'Needs attention'
                                : 'Queued'}{' '}
                          · {j.saved ? 1 + j.saved.extras.length : j.photos.length} photo(s)
                          {j.saved?.audio || j.voice ? ' · Voice' : ''}
                        </p>
                      </div>
                      <button
                        aria-label={'Remove local record ' + j.code}
                        disabled={!!active || !!inTab}
                        className="p-2 text-muted-foreground disabled:opacity-30"
                        onClick={() => remove(j)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    {j.error && <p className="text-xs text-red-500 my-2 break-words">{j.error}</p>}
                    {j.error && !!db && target && (
                      <button
                        className={link}
                        onClick={() => updateList({ ...j, error: undefined })}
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
                  className="w-full border border-border rounded-lg bg-secondary p-2 mt-3 text-xs"
                  rows={5}
                  value={prompt}
                  readOnly
                  onFocus={(e) => e.target.select()}
                />
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
