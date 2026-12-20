'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { privateSync, privateFiles } from '@/lib/quick-upload/private'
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
import { OwnerUnavailable, ownerDestination, relaySync } from '@/lib/quick-upload/relay'
import { geminiPrompt } from '@/lib/quick-upload/handoff'
import { openQueue, persist, queued, type Destination, type Job } from '@/lib/quick-upload/queue'

type Props = {
  shared: boolean
  canManage: boolean
  privateReady: boolean
  owner: string
}
const explain = (e: unknown) => (e instanceof Error ? e.message : 'Please try again.')
const link = 'inline-flex items-center gap-1.5 font-semibold underline underline-offset-4 text-xs'
const panel = 'min-w-0 border border-border rounded-2xl p-4 sm:p-6'

export default function QuickUpload({ shared, canManage, privateReady, owner }: Props) {
  const [db, setDb] = useState<IDBDatabase>()
  const [jobs, setJobs] = useState<Job[]>([])
  const [target, setTarget] = useState<Destination>()
  const [usePrivate, setUsePrivate] = useState(!shared)
  function selectDestination(mode: boolean) {
    setUsePrivate(mode)
    try {
      localStorage.setItem('acs-private-mode:' + owner, String(mode))
    } catch {
      // Storage restrictions can limit this preference to the current visit.
    }
  }
  const [unavailable, setUnavailable] = useState(false)
  const [problem, setProblem] = useState('')
  const [active, setActive] = useState('')
  const [online, setOnline] = useState(true)
  const [prompt, setPrompt] = useState('')
  const running = useRef(false)
  const pending = jobs.filter((j) => !j.saved)
  const upsert = useCallback(async (store: IDBDatabase, job: Job) => {
    await persist(store, job)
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
    openQueue(owner)
      .then(async (store) => {
        if (disposed) {
          store.close()
          return
        }
        connection = store
        const rows = await queued(store)
        if (!disposed) {
          try {
            if (shared && privateReady)
              setUsePrivate(localStorage.getItem('acs-private-mode:' + owner) === 'true')
          } catch {
            // Keep the configured default.
          }
          setJobs(rows)
          setDb(store)
        }
      })
      .catch(() => setProblem('Enable browser storage to queue products on this device.'))
    return () => {
      disposed = true
      window.removeEventListener('online', status)
      window.removeEventListener('offline', status)
      connection?.close()
    }
  }, [owner, shared, privateReady])

  const [check, setCheck] = useState(0)
  useEffect(() => {
    if (!shared || !db || !online || target || usePrivate) return
    let current = true
    ownerDestination()
      .then((destination) => {
        if (!current) return
        setUnavailable(false)
        setTarget(destination)
      })
      .catch(() => {
        if (current) setUnavailable(true)
      })
    return () => {
      current = false
    }
  }, [shared, db, online, target, check, usePrivate])

  async function add(photos: File[], voice?: File) {
    if (!db) throw new Error('Storage unavailable')
    const created = Date.now()
    const code =
      'ACS-' +
      created.toString(36).toUpperCase() +
      '-' +
      crypto.randomUUID().slice(0, 6).toUpperCase()
    await upsert(db, {
      code,
      created,
      photos,
      voice,
      target: usePrivate ? undefined : target,
      privateUpload: usePrivate,
    })
    toast.success('Queued on this device · ' + code)
  }

  useEffect(() => {
    if (!online || !db || running.current || active) return
    const candidate = jobs.find(
      (j) => !j.saved && !j.error && (j.privateUpload ? privateReady : !!target),
    )
    if (!candidate) return
    running.current = true
    const run = async () => {
      setActive(candidate.code)
      let item = candidate
      try {
        const latest = (await queued(db)).find((j) => j.code === item.code)
        if (!latest || latest.saved) {
          setJobs((prev) =>
            latest
              ? prev.map((j) => (j.code === latest.code ? latest : j))
              : prev.filter((j) => j.code !== item.code),
          )
          return
        }
        item = latest
        const checkpoint = async (partial: Job) => {
          item = partial
          await upsert(db, partial)
        }
        if (!item.privateUpload && !target) return
        const saved = item.privateUpload
          ? await privateSync(item)
          : await relaySync(target!, item, checkpoint)
        await upsert(db, {
          code: item.code,
          created: item.created,
          photos: [],
          saved,
          privateUpload: item.privateUpload,
          target: item.privateUpload ? undefined : target,
        })
      } catch (e) {
        const message =
          e instanceof OwnerUnavailable
            ? 'Drive sync is unavailable. Retry once the owner restores access.'
            : explain(e)
        if (e instanceof OwnerUnavailable) {
          setTarget(undefined)
          setUnavailable(true)
        }
        const failed = { ...item, error: message }
        if (navigator.onLine) await upsert(db, failed)
        else setOnline(false)
      }
    }
    const transfer = navigator.locks ? navigator.locks.request('acs-' + owner, run) : run()
    transfer
      .catch((e) => {
        setProblem(explain(e))
      })
      .finally(() => {
        running.current = false
        setActive('')
      })
  }, [jobs, db, active, target, online, owner, upsert, privateReady])

  async function remove(item: Job) {
    if (
      !db ||
      active === item.code ||
      !confirm(
        'Remove ' +
          item.code +
          ' from this browser? Any unsynced media will be lost. Uploaded files will stay unchanged.',
      )
    )
      return
    try {
      await persist(db, item, true)
      setJobs((prev) => prev.filter((j) => j.code !== item.code))
    } catch (e) {
      setProblem(explain(e))
    }
  }

  async function copy(item: Job) {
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
          ) : (usePrivate ? privateReady : target) ? (
            <CloudCheck size={16} />
          ) : (
            <Cloud size={16} />
          )}
          {!online
            ? 'Offline'
            : usePrivate
              ? privateReady
                ? 'Private storage'
                : 'On device'
              : target
                ? 'Connected'
                : 'On device'}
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
            {usePrivate && privateReady
              ? 'Next saves to private Supabase storage. Keep this page open until uploads finish.'
              : !usePrivate && target
                ? 'Keep this page open while uploading to Drive.'
                : 'Next queues on this device until storage is ready.'}{' '}
            Nothing is published to the shop.
          </p>
        </div>
        <div className="space-y-4 min-w-0">
          <section className={panel + ' text-sm space-y-3'}>
            <div className="flex items-center gap-2">
              <Cloud size={19} />
              <h3 className="font-bold text-base">Upload destination</h3>
            </div>
            {shared && privateReady && (
              <div className="flex gap-2">
                {[false, true].map((mode) => (
                  <button
                    key={String(mode)}
                    aria-pressed={usePrivate === mode}
                    disabled={!!active}
                    onClick={() => selectDestination(mode)}
                    className={
                      'rounded-xl px-3 py-3 font-semibold ' +
                      (usePrivate === mode ? 'bg-foreground text-background' : 'bg-secondary')
                    }
                  >
                    {mode ? 'Private storage' : 'Drive & Sheets'}
                  </button>
                ))}
              </div>
            )}
            {usePrivate ? (
              privateReady ? (
                <p>
                  Photos and voice are saved in private Supabase storage. No Drive files or
                  spreadsheet rows are created.
                </p>
              ) : (
                <p role="alert">
                  Private uploads need SUPABASE_SERVICE_ROLE_KEY on the admin server.
                </p>
              )
            ) : target ? (
              <>
                <p>
                  Automatic sync is on. Each product gets a Drive folder and one row in ACS Uploads.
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
              <p>Offline · New items stay on this device.</p>
            ) : unavailable ? (
              <>
                <p>
                  Drive sync is unavailable.{' '}
                  {privateReady
                    ? 'Choose Private storage above to upload new products immediately. '
                    : ''}
                  Drive items stay queued on this device.
                </p>
                <button
                  className={link}
                  onClick={() => {
                    setUnavailable(false)
                    setCheck((n) => n + 1)
                  }}
                >
                  Retry connection
                </button>
              </>
            ) : (
              <p role="status">Checking Drive sync…</p>
            )}
            <div className="flex flex-wrap gap-4">
              {privateReady && (
                <a className={link} href={privateFiles}>
                  Private files
                </a>
              )}
              {canManage && (
                <a href="/admin/quick-upload/settings" className={link}>
                  Owner settings
                </a>
              )}
            </div>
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
                          ? j.privateUpload
                            ? 'Saved privately'
                            : 'Saved to Google'
                          : active === j.code
                            ? 'Uploading…'
                            : j.error
                              ? 'Needs attention'
                              : j.privateUpload
                                ? 'Queued for private storage'
                                : 'Queued for Drive'}{' '}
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
                  {j.error && !!db && (j.privateUpload ? privateReady : target) && (
                    <button
                      className={link}
                      onClick={() =>
                        upsert(db, { ...j, error: undefined }).catch((e) => setProblem(explain(e)))
                      }
                    >
                      <RotateCw size={14} />
                      Retry
                    </button>
                  )}
                  {!j.saved &&
                    !j.target &&
                    !j.ids &&
                    !j.privateUpload &&
                    !!db &&
                    usePrivate &&
                    privateReady &&
                    !active && (
                      <button
                        className={link}
                        onClick={() =>
                          upsert(db, { ...j, privateUpload: true, error: undefined }).catch((e) =>
                            setProblem(explain(e)),
                          )
                        }
                      >
                        Save privately instead
                      </button>
                    )}
                  {j.saved && (
                    <div className="flex flex-wrap gap-3 mt-3">
                      <a className={link} target="_blank" rel="noreferrer" href={j.saved.folder}>
                        Files
                      </a>
                      {!j.privateUpload && (
                        <>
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
                        </>
                      )}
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
