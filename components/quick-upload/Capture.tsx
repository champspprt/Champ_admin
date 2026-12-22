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
        'relative rounded-xl overflow-hidden bg-secondary border-2 ' +
        (index ? 'border-transparent' : 'border-foreground')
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
        <span className="absolute bottom-1.5 left-1.5 flex gap-1 items-center rounded-md bg-black/75 text-white px-2 py-1 text-xs font-semibold">
          {index ? (
            '+' + index
          ) : (
            <>
              <Check size={12} /> Main
            </>
          )}
        </span>
      </button>
      <button
        type="button"
        className="absolute top-1 right-1 rounded-full p-2 bg-white text-black shadow"
        onClick={remove}
        aria-label={'Remove photo ' + (index + 1)}
      >
        <X size={15} />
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
      // Mobile pickers can revoke a temporary file when the input is cleared.
      // Make an independent copy while the original selection is still active.
      const copies: File[] = []
      for (const file of files) {
        const bytes = await file.arrayBuffer()
        if (bytes.byteLength !== file.size) throw Error('Incomplete selection')
        copies.push(new File([bytes], file.name, { type: file.type, lastModified: file.lastModified }))
      }
      if (kind === 'audio') setVoice(copies[0])
      else setPhotos((prev) => [...prev, ...copies])
    } catch {
      setError(kind === 'image'
        ? 'Could not read the photo. Save it to your phone and select it from Gallery.'
        : 'Could not read the voice file. Download it to your phone and attach it again.')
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
        MediaRecorder.isTypeSupported(t),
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
  const resumeUpload = useEffectEvent(() => { void next() })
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
    <section className="space-y-5 min-w-0">
      <fieldset disabled={mode !== 'idle' || !!inTab} className="space-y-3 min-w-0">
        <legend className="w-full flex items-center justify-between font-bold text-base">
          Product photos{' '}
          <span className="text-xs text-foreground/60 font-medium">{photos.length} / 12</span>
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
          <>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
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
            <p className="text-xs text-foreground/65">
              Tap a photo to choose which one Gemini should edit.
            </p>
          </>
        )}
        <div className={'grid grid-cols-2 gap-3 ' + (!photos.length ? 'h-32' : 'h-12')}>
          <button
            className={
              'quick-control bg-foreground text-background ' + (!photos.length ? 'flex-col' : '')
            }
            onClick={() => camera.current?.click()}
          >
            <Camera size={photos.length ? 18 : 26} />
            Camera
          </button>
          <button
            className={
              'quick-control border border-dashed border-foreground/40 bg-secondary/50 ' +
              (!photos.length ? 'flex-col' : '')
            }
            onClick={() => gallery.current?.click()}
          >
            <ImagePlus size={photos.length ? 18 : 26} />
            Gallery
          </button>
        </div>
        {!photos.length && (
          <p className="text-xs text-foreground/60">
            The first photo is for editing. Add other angles or labels if needed.
          </p>
        )}
      </fieldset>
      <div className="border-t border-border pt-4 space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="font-bold">Voice note</h3>
          <span className="text-xs text-foreground/60">Optional · 5 min recording</span>
        </div>
        {voice && audio && (
          <div className="flex gap-2 items-center">
            <audio src={audio} controls className="w-0 min-w-0 flex-1 h-11" />
            <button
              disabled={mode !== 'idle' || !!inTab}
              onClick={() => setVoice(undefined)}
              aria-label="Delete audio"
              className="p-3 text-red-500"
            >
              <Trash2 size={18} />
            </button>
          </div>
        )}
        <div className="flex gap-2">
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
              onClick={() => {
                if (recorder.current?.state === 'recording') {
                  setMode('stopping')
                  recorder.current.stop()
                }
              }}
              className="quick-control flex-1 bg-red-600 text-white"
            >
              <Square size={14} fill="currentColor" /> Stop · {Math.floor(seconds / 60)}:
              {String(seconds % 60).padStart(2, '0')}
            </button>
          ) : (
            <button
              className="quick-control flex-1 bg-secondary"
              disabled={mode !== 'idle' || !!inTab}
              onClick={record}
            >
              <Mic size={18} />
              {mode === 'starting' ? 'Connecting…' : voice ? 'Record again' : 'Record voice'}
            </button>
          )}
          <button
            className="quick-control border border-border px-4"
            disabled={mode !== 'idle' || !!inTab}
            onClick={() => sound.current?.click()}
          >
            <Paperclip size={17} />
            Attach
          </button>
        </div>
        <p className="text-xs leading-5 text-foreground/65">
          Say the name, price and size in Malayalam or English.
        </p>
      </div>
      {mode === 'reading' && <p role="status">Preparing files…</p>}
      {inTab && (
        <div className="space-y-2 text-sm" role="status">
          <p>No offline copy. Keep this tab open until Drive and Sheets confirm {inTab}.</p>
          {mode === 'idle' && (
            <button type="button" className="underline" onClick={() => { setError(''); onEdit() }}>
              Return to editing
            </button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-500">
          {error}
        </p>
      )}
      <button
        onClick={next}
        disabled={!photos.length || mode !== 'idle'}
        className="lime-btn w-full !min-h-14 disabled:opacity-50"
      >
        {mode === 'saving' ? (
          <><LoaderCircle className="animate-spin" />{inTab ? 'Uploading…' : 'Saving…'}</>
        ) : (
          <>
            {inTab ? 'Retry upload' : 'Next product'} <ArrowRight size={19} />
          </>
        )}
      </button>
    </section>
  )
}
