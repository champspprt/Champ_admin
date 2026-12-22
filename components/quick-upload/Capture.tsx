'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  ArrowRight,
  Camera,
  Check,
  ImagePlus,
  LoaderCircle,
  Mic,
  Paperclip,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import Image from 'next/image'
import { validFile } from '@/lib/quick-upload/google'

const VOICE_CHECKLIST = ['Name', 'Brand', 'Size', 'Price', 'Condition', 'Color / Flaws']

function useFileUrl(file: File | undefined) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!file) return
    const next = URL.createObjectURL(file)
    let mounted = true
    queueMicrotask(() => {
      if (mounted) setUrl(next)
    })
    return () => {
      mounted = false
      URL.revokeObjectURL(next)
    }
  }, [file])
  return file ? url : ''
}

function Photo({
  file,
  index,
  select,
  remove,
}: {
  file: File
  index: number
  select: () => void
  remove: () => void
}) {
  const url = useFileUrl(file)
  const [failed, setFailed] = useState(false)
  return (
    <div
      className={
        'relative rounded-xl overflow-hidden bg-secondary border-2 transition-colors ' +
        (index ? 'border-transparent hover:border-border' : 'border-[#cdf950]')
      }
    >
      <button
        type="button"
        className="block w-full aspect-[4/5]"
        onClick={select}
        aria-label={'Make photo ' + (index + 1) + ' main'}
        aria-pressed={!index}
      >
        {url && !failed ? (
          <Image
            unoptimized
            width={240}
            height={300}
            className="w-full h-full object-cover"
            alt={'Product ' + (index + 1)}
            src={url}
            onError={() => setFailed(true)}
          />
        ) : (
          <span className="text-xs block break-all px-1">{file.name}</span>
        )}
        <span
          className={
            'absolute bottom-1.5 left-1.5 flex gap-1 items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ' +
            (index ? 'bg-black/70 text-white' : 'bg-[#cdf950] text-[#0f120e]')
          }
        >
          {index ? (
            '+' + index
          ) : (
            <>
              <Check size={11} strokeWidth={3} /> Main
            </>
          )}
        </span>
      </button>
      <button
        type="button"
        className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full grid place-items-center bg-black/65 text-white backdrop-blur-sm transition-opacity hover:bg-black/85 active:scale-90"
        onClick={remove}
        aria-label={'Remove photo ' + (index + 1)}
      >
        <X size={14} />
      </button>
    </div>
  )
}

type CaptureProps = {
  add: (photos: File[], voice?: File) => Promise<void>
  inTab?: string
  resume: boolean
  onEdit: () => void
}

export default function Capture({ add, inTab, onEdit, resume }: CaptureProps) {
  const [photos, setPhotos] = useState<File[]>([])
  const [voice, setVoice] = useState<File>()
  const audio = useFileUrl(voice)
  const [mode, setMode] = useState<'idle' | 'starting' | 'recording' | 'stopping' | 'reading' | 'saving'>('idle')
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState('')
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const sound = useRef<HTMLInputElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      recorder.current?.stream.getTracks().forEach((t) => t.stop())
    }
  }, [])

  useEffect(() => {
    if (mode !== 'recording') return
    const start = Date.now()
    const id = setInterval(() => {
      const elapsed = Math.floor((Date.now() - start) / 1000)
      setSeconds(elapsed)
      if (elapsed >= 300 && recorder.current?.state === 'recording') recorder.current.stop()
    }, 500)
    return () => clearInterval(id)
  }, [mode])

  async function choose(input: HTMLInputElement, kind: 'image' | 'audio') {
    const files = Array.from(input.files || [])
    if (!files.length) return
    setMode('reading')
    setError('')
    try {
      if (!files.every((f) => validFile(f, kind)))
        return setError('Choose a supported ' + kind + ' file up to 30 MB each.')
      if (kind === 'image' && photos.length + files.length > 12)
        return setError('Choose up to 12 photos per product.')
      const copies: File[] = []
      for (const file of files) {
        const bytes = await file.arrayBuffer()
        if (bytes.byteLength !== file.size) throw Error('Incomplete selection')
        copies.push(new File([bytes], file.name, { type: file.type, lastModified: file.lastModified }))
      }
      if (kind === 'audio') setVoice(copies[0])
      else setPhotos((prev) => [...prev, ...copies])
    } catch {
      setError(
        kind === 'image'
          ? 'Could not read the photo. Save it to your phone and select it from Gallery.'
          : 'Could not read the voice file. Download it to your phone and attach it again.'
      )
    } finally {
      input.value = ''
      setMode('idle')
    }
  }

  async function record() {
    setError('')
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
      return setError('Recording needs HTTPS and microphone support. You can attach an audio file.')
    setMode('starting')
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!alive.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus'].find((t) =>
        MediaRecorder.isTypeSupported(t)
      )
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
      recorder.current = rec
      const parts: Blob[] = []
      let broken = false
      rec.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data)
      }
      rec.onerror = () => {
        broken = true
        rec.stream.getTracks().forEach((t) => t.stop())
        setError('Recording interrupted. Please retry.')
        setMode('idle')
      }
      rec.onstop = () => {
        rec.stream.getTracks().forEach((t) => t.stop())
        if (!alive.current || broken) return
        const mime = (parts[0]?.type || rec.mimeType).split(';')[0]
        const file = new File(parts, 'voice.' + (mime === 'audio/mp4' ? 'm4a' : mime.split('/')[1]), {
          type: mime,
        })
        if (validFile(file, 'audio')) setVoice(file)
        else setError('No usable audio captured. Try again or attach a file.')
        setMode('idle')
      }
      rec.start()
      setSeconds(0)
      setMode('recording')
    } catch {
      stream?.getTracks().forEach((t) => t.stop())
      setMode('idle')
      setError('Allow microphone access, or attach an audio file.')
    }
  }

  const resumeUpload = useEffectEvent(() => {
    void next()
  })
  useEffect(() => {
    if (resume && mode === 'idle') resumeUpload()
  }, [resume, mode])

  async function next() {
    if (!photos.length || mode !== 'idle') return
    setMode('saving')
    setError('')
    try {
      await add(photos, voice)
      setVoice(undefined)
      setPhotos([])
      setSeconds(0)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Upload interrupted. Keep this tab open and retry.')
    } finally {
      setMode('idle')
    }
  }

  return (
    <section className="min-w-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)] gap-5 lg:gap-7 items-start">
      {/* Left: Photos */}
      <fieldset disabled={mode !== 'idle' || !!inTab} className="space-y-3 min-w-0">
        <legend className="w-full flex items-center justify-between text-sm font-semibold">
          <span>Photos</span>
          <span className="text-xs text-muted-foreground font-normal tabular-nums">
            {photos.length} / 12
          </span>
        </legend>

        <input
          ref={camera}
          type="file"
          hidden
          accept="image/*"
          capture="environment"
          aria-label="Take a photo"
          onChange={(e) => choose(e.target, 'image')}
        />
        <input
          ref={gallery}
          type="file"
          hidden
          multiple
          accept="image/*"
          aria-label="Choose product photos"
          onChange={(e) => choose(e.target, 'image')}
        />

        {photos.length > 0 && (
          <div className="space-y-2">
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {photos.map((f, i) => (
                <Photo
                  key={f.name + f.lastModified + f.size + i}
                  file={f}
                  index={i}
                  select={() => setPhotos([f, ...photos.filter((_, j) => j !== i)])}
                  remove={() => setPhotos(photos.filter((_, j) => j !== i))}
                />
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Tap any photo to set it as <strong>Main</strong>.
            </p>
          </div>
        )}

        <div className={'grid grid-cols-2 gap-2.5 ' + (!photos.length ? 'min-h-[144px]' : 'h-12')}>
          <button
            type="button"
            className={
              'quick-control rounded-xl bg-foreground text-background transition-all active:scale-[0.98] ' +
              (!photos.length ? 'flex-col h-full gap-2' : 'h-12')
            }
            onClick={() => camera.current?.click()}
          >
            <Camera size={photos.length ? 18 : 24} />
            <span>Camera</span>
          </button>
          <button
            type="button"
            className={
              'quick-control rounded-xl border border-dashed border-foreground/30 bg-secondary/40 hover:bg-secondary/70 transition-all active:scale-[0.98] ' +
              (!photos.length ? 'flex-col h-full gap-2' : 'h-12')
            }
            onClick={() => gallery.current?.click()}
          >
            <ImagePlus size={photos.length ? 18 : 24} />
            <span>Gallery</span>
          </button>
        </div>

        {!photos.length && (
          <p className="text-xs text-muted-foreground leading-5">
            First photo becomes the main cover. Add angles, size tag, or flaw shots.
          </p>
        )}
      </fieldset>

      {/* Right: Voice Note + Reminder + Submit */}
      <div className="space-y-4 border-t border-border pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-7 min-w-0">
        <div className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold">Voice note</h3>
            <span className="text-xs text-muted-foreground">Optional · 5 min max</span>
          </div>

          {/* Voice Reminder Checklist */}
          <div className="rounded-xl bg-secondary/50 border border-border p-3 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Say in voice note
            </p>
            <div className="flex flex-wrap gap-1.5">
              {VOICE_CHECKLIST.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center px-2 py-0.5 rounded-md bg-card border border-border text-[11.5px] font-medium text-foreground"
                >
                  {item}
                </span>
              ))}
            </div>
            <p className="text-[11.5px] text-muted-foreground leading-relaxed">
              e.g. “Nike Dunk Low, UK 9, ₹9500, excellent, box undu”
            </p>
          </div>

          {voice && audio && (
            <div className="flex gap-2 items-center rounded-xl bg-secondary/40 border border-border px-2 py-1.5">
              <audio src={audio} controls className="w-0 min-w-0 flex-1 h-10" />
              <button
                type="button"
                disabled={mode !== 'idle' || !!inTab}
                onClick={() => setVoice(undefined)}
                aria-label="Delete audio"
                className="w-9 h-9 rounded-lg grid place-items-center text-red-500 hover:bg-red-500/10 transition-colors shrink-0"
              >
                <Trash2 size={17} />
              </button>
            </div>
          )}

          <div className="flex gap-2.5">
            <input
              ref={sound}
              type="file"
              hidden
              accept="audio/*"
              aria-label="Choose voice file"
              onChange={(e) => choose(e.target, 'audio')}
            />
            {mode === 'recording' ? (
              <button
                type="button"
                onClick={() => {
                  if (recorder.current?.state === 'recording') {
                    setMode('stopping')
                    recorder.current.stop()
                  }
                }}
                className="quick-control flex-1 h-12 rounded-xl bg-red-600 text-white active:scale-[0.98]"
              >
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                <Square size={13} fill="currentColor" />
                <span className="tabular-nums">
                  Stop · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
                </span>
              </button>
            ) : (
              <button
                type="button"
                className="quick-control flex-1 h-12 rounded-xl bg-secondary border border-border hover:bg-secondary/80 active:scale-[0.98]"
                disabled={mode !== 'idle' || !!inTab}
                onClick={record}
              >
                <Mic size={17} />
                <span>{mode === 'starting' ? 'Connecting…' : voice ? 'Record again' : 'Record'}</span>
              </button>
            )}
            <button
              type="button"
              className="quick-control h-12 rounded-xl border border-border bg-card hover:bg-secondary px-4 active:scale-[0.98]"
              disabled={mode !== 'idle' || !!inTab}
              onClick={() => sound.current?.click()}
            >
              <Paperclip size={16} />
              <span>Attach</span>
            </button>
          </div>
        </div>

        {mode === 'reading' && (
          <p role="status" className="text-xs text-muted-foreground flex items-center gap-2">
            <LoaderCircle size={14} className="animate-spin" /> Preparing files…
          </p>
        )}

        {inTab && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-1.5 text-xs" role="status">
            <p>No offline copy. Keep this tab open until Drive and Sheets confirm {inTab}.</p>
            {mode === 'idle' && (
              <button
                type="button"
                className="font-semibold underline underline-offset-2"
                onClick={() => {
                  setError('')
                  onEdit()
                }}
              >
                Return to editing
              </button>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-red-500 leading-relaxed">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={next}
          disabled={!photos.length || mode !== 'idle'}
          className="lime-btn w-full !min-h-[52px] !rounded-xl !text-sm disabled:opacity-45 transition-all active:scale-[0.98]"
        >
          {mode === 'saving' ? (
            <>
              <LoaderCircle size={18} className="animate-spin" />
              <span>{inTab ? 'Uploading…' : 'Saving…'}</span>
            </>
          ) : (
            <>
              <span>{inTab ? 'Retry upload' : 'Next product'}</span>
              <ArrowRight size={18} />
            </>
          )}
        </button>
      </div>
    </section>
  )
}
