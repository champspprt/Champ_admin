'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Script from 'next/script'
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
import {
  googleCode,
  googleSession,
  rememberGoogle,
  destinationKey,
  restoreDestination,
  MissingDestination,
  authorize,
  GoogleError,
  identity,
  pick,
  prepare,
  syncJob,
} from '@/lib/quick-upload/google'
import {
  OwnerUnavailable,
  ownerDestination,
  relaySync,
  disconnectOwner,
} from '@/lib/quick-upload/relay'
import { geminiPrompt } from '@/lib/quick-upload/handoff'
import { openQueue, persist, queued, type Destination, type Job } from '@/lib/quick-upload/queue'

type Props = {
  shared: boolean
  canManage: boolean
  remember: boolean
  fixedFolder: string
  fixedSheet: string
  owner: string
  clientId: string
  pickerKey: string
}
type Session = { token: string; account: string; target?: Destination }
const explain = (e: unknown) => (e instanceof Error ? e.message : 'Please try again.')
const link = 'inline-flex items-center gap-1.5 font-semibold underline underline-offset-4 text-xs'
const panel = 'min-w-0 border border-border rounded-2xl p-4 sm:p-6'

export default function QuickUpload({
  shared,
  canManage,
  remember,
  fixedFolder,
  fixedSheet,
  owner,
  clientId,
  pickerKey,
}: Props) {
  const [db, setDb] = useState<IDBDatabase>()
  const [jobs, setJobs] = useState<Job[]>([])
  const [session, setSession] = useState<Session>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [active, setActive] = useState('')
  const [online, setOnline] = useState(true)
  const [folder, setFolder] = useState('')
  const [sheet, setSheet] = useState('')
  const [missing, setMissing] = useState(false)
  const pinned = !!(fixedFolder || fixedSheet)
  const [prompt, setPrompt] = useState('')
  const running = useRef(false)
  const pending = jobs.filter((j) => !j.saved)
  const target = session?.target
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
  }, [owner])

  const [check, setCheck] = useState(0)
  useEffect(() => {
    if (!shared || !db || !online || target) return
    let current = true
    ownerDestination()
      .then((destination) => {
        if (!current) return
        setProblem('')
        setSession({ token: '', account: destination.account, target: destination })
      })
      .catch((error) => {
        if (current) setProblem(explain(error))
      })
    return () => {
      current = false
    }
  }, [shared, db, online, target, check])

  const [restoring, setRestoring] = useState(remember)
  const restoreOnce = useRef(false)
  useEffect(() => {
    if (!remember || !clientId || !db || !online || restoreOnce.current) return
    restoreOnce.current = true
    async function resume(store: IDBDatabase) {
      try {
        const token = await googleSession('resume')
        if (!token) return
        const account = await identity(token)
        if (pinned && (!fixedFolder || !fixedSheet))
          throw Error('Check both Quick Upload destination settings.')
        const saved = pinned
          ? undefined
          : restoreDestination(owner, account, await queued(store), localStorage)
        const root = fixedFolder || saved?.root || ''
        const file = fixedSheet || saved?.sheet || ''
        setFolder(root)
        setSheet(file)
        setSession({ account, token })
        if (
          root &&
          file &&
          localStorage.getItem(destinationKey(owner, account) + ':sync') ===
            JSON.stringify([root, file])
        ) {
          const destination = await prepare(token, account, root, file)
          setSession({ account, token, target: destination })
        }
      } catch (e) {
        setProblem(explain(e))
      } finally {
        setRestoring(false)
      }
    }
    void resume(db)
  }, [remember, clientId, db, online, owner, pinned, fixedFolder, fixedSheet])

  async function manageConnection() {
    if (!canManage) return
    if (
      target &&
      !confirm(
        'Disconnect Google for all admins on this site? Queued items will stay on their devices.',
      )
    )
      return
    setBusy(true)
    try {
      if (target) {
        await disconnectOwner()
        setSession(undefined)
      } else {
        const destination = await ownerDestination(await googleCode(clientId))
        setSession({ token: '', account: destination.account, target: destination })
      }
      setProblem('')
    } catch (error) {
      setProblem(explain(error))
    } finally {
      setBusy(false)
    }
  }

  async function disconnect() {
    setBusy(true)
    try {
      if (remember) await googleSession('disconnect')
      if (session) localStorage.removeItem(destinationKey(owner, session.account) + ':sync')
      setSession(undefined)
    } catch (e) {
      setProblem(explain(e))
    } finally {
      setBusy(false)
    }
  }

  async function add(photos: File[], voice?: File) {
    if (!db) throw new Error('Storage unavailable')
    const created = Date.now()
    const code =
      'ACS-' +
      created.toString(36).toUpperCase() +
      '-' +
      crypto.randomUUID().slice(0, 6).toUpperCase()
    await upsert(db, { code, created, photos, voice, target })
    toast.success('Queued on this device · ' + code)
  }

  async function setup(action: 'connect' | 'folder' | 'sheet' | 'start' | 'create') {
    setMissing(false)
    setProblem('')
    setBusy(true)
    try {
      if (action === 'connect') {
        const token = remember ? await rememberGoogle(clientId) : await authorize(clientId)
        const account = await identity(token)
        if (pinned && (!fixedFolder || !fixedSheet))
          throw new Error('Set both ACS_UPLOAD_FOLDER_ID and ACS_UPLOAD_SHEET_ID.')
        const saved = pinned ? undefined : restoreDestination(owner, account, jobs, localStorage)
        setFolder(fixedFolder || saved?.root || '')
        setSheet(fixedSheet || saved?.sheet || '')
        setSession({ token, account })
      } else if (session) {
        if (action === 'start' || action === 'create') {
          const destination = await prepare(
            session.token,
            session.account,
            folder,
            sheet,
            action === 'create',
          )
          localStorage.setItem(destinationKey(owner, session.account), JSON.stringify(destination))
          if (remember)
            localStorage.setItem(
              destinationKey(owner, session.account) + ':sync',
              JSON.stringify([destination.root, destination.sheet]),
            )
          setFolder(destination.root)
          setSheet(destination.sheet)
          setSession({ ...session, target: destination })
          setJobs((prev) => prev.map((j) => (j.saved ? j : { ...j, error: undefined })))
        } else {
          const id = await pick(session.token, clientId, pickerKey, action === 'folder')
          if (id) (action === 'folder' ? setFolder : setSheet)(id)
        }
      }
    } catch (e) {
      if (e instanceof GoogleError && e.status === 401) setSession(undefined)
      setMissing(e instanceof MissingDestination)
      setProblem(explain(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!online || !db || !target || !session || running.current || active) return
    const candidate = jobs.find((j) => !j.saved && !j.error)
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
        const upload = (token: string) =>
          shared ? relaySync(target, item, checkpoint) : syncJob(token, target, item, checkpoint)
        const saved = await upload(session.token).catch(async (error) => {
          if (!remember || !(error instanceof GoogleError) || error.status !== 401) throw error
          const token = await googleSession('resume')
          if (!token || (await identity(token)) !== session.account) throw error
          setSession({ ...session, token })
          return upload(token)
        })
        await upsert(db, { code: item.code, created: item.created, photos: [], saved, target })
      } catch (e) {
        if (e instanceof GoogleError && e.status === 401) setSession(undefined)
        const message = explain(e)
        if (shared && e instanceof OwnerUnavailable) {
          setSession(undefined)
          setProblem(message)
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
        setSession(undefined)
      })
      .finally(() => {
        running.current = false
        setActive('')
      })
  }, [jobs, db, active, session, target, online, owner, upsert, remember, shared])

  async function remove(item: Job) {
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
      {clientId && (!shared || (!target && problem)) && (
        <Script
          src="https://accounts.google.com/gsi/client"
          onError={() => setProblem('Google sign-in could not load. Check your connection.')}
        />
      )}
      {clientId && pickerKey && <Script src="https://apis.google.com/js/api.js" />}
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
            {target
              ? 'Keep this page open while uploading.'
              : shared
                ? 'Next saves on this device until sync is ready.'
                : 'Next saves on this device. Connect Google below to upload.'}{' '}
            Nothing is published to the shop.
          </p>
        </div>
        <div className="space-y-4 min-w-0">
          <section className={panel + ' text-sm space-y-3'}>
            <div className="flex items-center gap-2">
              <Cloud size={19} />
              <h3 className="font-bold text-base">Drive &amp; Sheets</h3>
            </div>
            {shared ? (
              <>
                {target ? (
                  <>
                    <p>
                      Automatic sync is on. Next product saves photos and voice to Drive and adds
                      one row to ACS Uploads.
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
                ) : problem ? (
                  <button
                    className={link}
                    disabled={!db}
                    onClick={() => {
                      setProblem('')
                      setCheck((n) => n + 1)
                    }}
                  >
                    Retry connection
                  </button>
                ) : (
                  <p role="status">Checking the upload folder and spreadsheet…</p>
                )}
                {canManage &&
                  (target || problem) &&
                  (target ? (
                    <button
                      className={link}
                      disabled={busy || !!active || !online}
                      onClick={manageConnection}
                    >
                      Disconnect for all admins
                    </button>
                  ) : !clientId ? (
                    <p>Set GOOGLE_CLIENT_ID on this deployment.</p>
                  ) : (
                    <>
                      <p>
                        Connect the account that owns the upload folder and spreadsheet. All
                        signed-in admins on this site can then upload to them.
                      </p>
                      <button
                        className="quick-control bg-foreground text-background w-full"
                        disabled={busy || !db || !online}
                        onClick={manageConnection}
                      >
                        {busy ? 'Connecting…' : 'Connect Google for all admins'}
                      </button>
                    </>
                  ))}
              </>
            ) : !clientId ? (
              <p>Google setup is pending. Add GOOGLE_CLIENT_ID to the admin deployment to sync.</p>
            ) : restoring ? (
              <p>
                {online
                  ? 'Checking saved Google connection…'
                  : 'Offline · Photos and voice stay queued.'}
              </p>
            ) : !session ? (
              <>
                <p>
                  Use your Google account for private uploads.{' '}
                  {remember
                    ? 'This browser will reconnect and resume pending uploads after Start sync. Disconnect to forget this connection.'
                    : 'Reconnect after a reload or when Google access expires.'}
                </p>
                <button
                  className="quick-control bg-foreground text-background w-full"
                  disabled={!online || !db || busy}
                  onClick={() => setup('connect')}
                >
                  {busy ? 'Connecting…' : 'Connect Google'}
                </button>
              </>
            ) : (
              <>
                <p className="break-all text-xs text-foreground/70">{session.account}</p>
                {!target ? (
                  <>
                    <p>
                      Use the app’s private folder and spreadsheet. ACS Uploads holds the links and
                      status. ACS Details holds the reviewed product details. Missing tabs are
                      created on sync.
                    </p>
                    {sheet && (
                      <a
                        className={link}
                        target="_blank"
                        rel="noreferrer"
                        href={'https://docs.google.com/spreadsheets/d/' + sheet + '/edit'}
                      >
                        {pinned ? 'Fixed spreadsheet' : 'Saved spreadsheet'} · {sheet.slice(-8)}
                      </a>
                    )}
                    {missing && !pinned && (
                      <button
                        className={link}
                        disabled={busy || !online}
                        onClick={() => {
                          if (
                            window.confirm(
                              'Create missing Quick Upload files in ' +
                                session.account +
                                '? Existing uploads will stay in their original sheet.',
                            )
                          )
                            void setup('create')
                        }}
                      >
                        Create missing files and sync
                      </button>
                    )}
                    {pickerKey && !pinned && (
                      <div className="flex gap-4 flex-wrap">
                        <button className={link} disabled={busy} onClick={() => setup('folder')}>
                          {folder ? 'Folder selected ✓' : 'Choose folder'}
                        </button>
                        <button className={link} disabled={busy} onClick={() => setup('sheet')}>
                          {sheet ? 'Sheet selected ✓' : 'Choose spreadsheet'}
                        </button>
                      </div>
                    )}
                    <button
                      className="quick-control bg-foreground text-background w-full"
                      disabled={!online || busy}
                      onClick={() => setup('start')}
                    >
                      {busy ? 'Preparing…' : 'Start sync · ' + pending.length + ' pending'}
                    </button>
                  </>
                ) : (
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
                )}
                <button
                  disabled={restoring || busy || !!active}
                  onClick={disconnect}
                  className="text-xs underline disabled:opacity-50"
                >
                  Disconnect
                </button>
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
                          ? 'Saved to Google'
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
                        upsert(db, { ...j, error: undefined }).catch((e) => setProblem(explain(e)))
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
