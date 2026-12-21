'use client'

import { useState, useRef, useEffect } from 'react'
import { Upload, X, ArrowUp, ArrowDown, Camera, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import Image from '@/components/CatalogImage'
import { optimizeImage } from '@/lib/image-optimizer'

interface UploadedImage {
  url: string
  r2_key: string
  sort_order: number
  is_primary: boolean
  file?: File
}

interface ImageUploaderProps {
  privateCatalog?: boolean
  onBusy?: (busy: boolean) => void
  images: UploadedImage[]
  onChange: (images: UploadedImage[]) => void
}

export default function ImageUploader({ privateCatalog, images, onChange, onBusy }: ImageUploaderProps) {
  const [uploading, setUploading] = useState(false)
  const replaceIndex = useRef<number | null>(null)
  const replaceRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)

  // Viewfinder Camera Modal State
  const [showCameraModal, setShowCameraModal] = useState(false)
  const [cameraLoading, setCameraLoading] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)

  useEffect(() => { onBusy?.(uploading || capturing) }, [uploading, capturing, onBusy])

  // Compression options state
  const [showSettings, setShowSettings] = useState(false)
  const [maxSizeMB, setMaxSizeMB] = useState<number>(0.3)
  const [maxWidthHeight, setMaxWidthHeight] = useState<number>(1600)
  const [compressionMode, setCompressionMode] = useState<string>('optimized') // 'optimized', 'high', 'balanced', 'standard', 'raw', 'custom'

  // Clean up camera stream if component unmounts while modal is active
  useEffect(() => {
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop())
      }
    }
  }, [])

  // Load configuration from local storage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem('upload_compression_config')
      if (stored) {
        const config = JSON.parse(stored)
        if (config.mode) setCompressionMode(config.mode)
        if (config.size !== undefined) setMaxSizeMB(config.size)
        if (config.dimension !== undefined) setMaxWidthHeight(config.dimension)
      }
    } catch (err) {
      console.error('Failed to load compression config:', err)
    }
  }, [])

  const saveConfig = (mode: string, size: number, dimension: number) => {
    setCompressionMode(mode)
    setMaxSizeMB(size)
    setMaxWidthHeight(dimension)
    try {
      localStorage.setItem(
        'upload_compression_config',
        JSON.stringify({ mode, size, dimension })
      )
    } catch (err) {
      console.error('Failed to save compression config:', err)
    }
  }

  // Helper to rename filename extension to .webp
  const renameToWebp = (name: string): string => {
    const lastDot = name.lastIndexOf('.')
    if (lastDot !== -1) {
      return name.substring(0, lastDot) + '.webp'
    }
    return name + '.webp'
  }

  // Compress helper converting format to WebP / optimized format
  const compressImage = async (file: File): Promise<File> => {
    if (!file.type.startsWith('image/') || compressionMode === 'raw') return file
    try {
      const targetSizeKB = (compressionMode === 'optimized' ? 0.3 : maxSizeMB) * 1024
      const targetDimension = compressionMode === 'optimized' ? 1600 : maxWidthHeight

      return await optimizeImage(file, {
        targetSizeKB,
        maxWidthOrHeight: targetDimension,
        minQuality: 0.75,
        maxQuality: 0.85,
        useWebWorker: true
      })
    } catch (err) {
      console.warn('Compression failed, using original file:', err)
      return file
    }
  }

  const processFile = async (file: File): Promise<UploadedImage> => {
    if (privateCatalog) {
      if (file.size > 4000000) throw Error('Use optimized mode for large catalog photos.')
      const result = await fetch('/api/admin/catalog/photo', { method: 'POST', body: file })
      if (!result.ok) throw Error('Private catalog upload failed. Check Blob storage.')
      const image = await result.json()
      return { ...image, sort_order: images.length, is_primary: !images.length }
    }
    const signatureRes = await fetch('/api/admin/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: file.name, contentType: file.type })
    })

    if (!signatureRes.ok) {
      throw new Error('Failed to get upload signature')
    }

    const { uploadUrl, fileUrl, r2Key, isMock } = await signatureRes.json()

    if (isMock) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.readAsDataURL(file)
        reader.onload = () => {
          resolve({
            url: reader.result as string,
            r2_key: r2Key,
            sort_order: images.length,
            is_primary: images.length === 0
          })
        }
        reader.onerror = (error) => reject(error)
      })
    }

    const uploadRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file
    })

    if (!uploadRes.ok) {
      throw new Error('Upload to storage failed')
    }

    return {
      url: fileUrl,
      r2_key: r2Key,
      sort_order: images.length,
      is_primary: images.length === 0
    }
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (files.length === 0) return

    setUploading(true)
    const toastId = toast.loading(`Processing and uploading ${files.length} image(s)...`)

    try {
      const compressedFiles = await Promise.all(
        files.map(async (file) => {
          return await compressImage(file)
        })
      )

      const uploadPromises = compressedFiles.map((file) => processFile(file))
      const newImages = await Promise.all(uploadPromises)

      const next = [...images]
      if (e.target === replaceRef.current && replaceIndex.current !== null) {
        next[replaceIndex.current] = newImages[0]
      } else {
        next.push(...newImages)
      }
      const updated = next.map((img, idx) => ({
        ...img,
        sort_order: idx,
        is_primary: idx === 0
      }))

      onChange(updated)
      toast.success('Images uploaded successfully', { id: toastId })
    } catch (err: any) {
      console.error(err)
      toast.error(err.message || 'Image upload failed', { id: toastId })
    } finally {
      setUploading(false)
      replaceIndex.current = null
      if (replaceRef.current) replaceRef.current.value = ''
      if (fileInputRef.current) fileInputRef.current.value = ''
      if (cameraInputRef.current) cameraInputRef.current.value = ''
    }
  }

  // Multi-shot In-App Camera functions
  const openInAppCamera = async () => {
    setCameraLoading(true)
    setShowCameraModal(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false
      })
      mediaStreamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
    } catch (err: any) {
      console.error('Error starting camera stream:', err)
      toast.error('Failed to open camera: ' + (err.message || 'Permission denied'))
      closeInAppCamera()
    } finally {
      setCameraLoading(false)
    }
  }

  const closeInAppCamera = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop())
      mediaStreamRef.current = null
    }
    setShowCameraModal(false)
  }

  const capturePhoto = async () => {
    if (!videoRef.current || capturing) return
    setCapturing(true)
    
    try {
      const video = videoRef.current
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth || 1280
      canvas.height = video.videoHeight || 720
      
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Could not instantiate canvas context')
      
      // Draw frame to canvas
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      
      // Convert to file
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88))
      if (!blob) throw new Error('Blob creation failed')
      
      const file = new File([blob], `snap-${Date.now()}.jpg`, { type: 'image/jpeg' })
      
      // Compress
      const compressed = await compressImage(file)
      
      // Upload
      const newImg = await processFile(compressed)
      
      // Update state
      const updated = [...images, newImg].map((img, idx) => ({
        ...img,
        sort_order: idx,
        is_primary: idx === 0
      }))
      
      onChange(updated)
      toast.success('Snap uploaded successfully')
    } catch (err: any) {
      console.error(err)
      toast.error('Capture failed: ' + err.message)
    } finally {
      setCapturing(false)
    }
  }

  const removeImage = (indexToRemove: number) => {
    const updated = images
      .filter((_, idx) => idx !== indexToRemove)
      .map((img, idx) => ({
        ...img,
        sort_order: idx,
        is_primary: idx === 0
      }))
    onChange(updated)
  }

  const setPrimary = (index: number) => {
    const ordered = [...images]
    ordered.unshift(...ordered.splice(index, 1))
    onChange(ordered.map((img, i) => ({...img, sort_order:i, is_primary:i===0})))
  }

  const moveImage = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1
    if (targetIndex < 0 || targetIndex >= images.length) return

    const updated = [...images]
    const temp = updated[index]
    updated[index] = updated[targetIndex]
    updated[targetIndex] = temp

    const final = updated.map((img, idx) => ({
      ...img,
      sort_order: idx,
      is_primary: idx === 0
    }))

    onChange(final)
  }

  return (
    <div className="space-y-4">
      <input hidden ref={replaceRef} type="file" accept="image/*" onChange={handleFileChange} aria-label="Replacement photo"/>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <label className="text-sm font-semibold">
              Product photos
            </label>
            <button
              type="button"
              onClick={() => setShowSettings(!showSettings)}
              className="text-[9px] font-bold uppercase text-foreground/45 hover:text-foreground border border-border/20 px-2 py-0.5 rounded-sm transition-all cursor-pointer"
            >
              Settings
            </button>
          </div>
          <span className="text-xs text-foreground/70">
            First photo is the cover
          </span>
        </div>

        {/* Compression Options panel */}
        {showSettings && (
          <div className="p-3 border border-border/20 bg-secondary/5 rounded-sm grid grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <label className="text-[9px] font-bold uppercase text-foreground/50 block">Compression Level</label>
              <select
                value={compressionMode}
                onChange={(e) => {
                  const val = e.target.value
                  if (val === 'optimized') saveConfig('optimized', 0.3, 1600)
                  else if (val === 'high') saveConfig('high', 0.2, 1080)
                  else if (val === 'balanced') saveConfig('balanced', 0.5, 1920)
                  else if (val === 'standard') saveConfig('standard', 1.0, 1920)
                  else if (val === 'raw') saveConfig('raw', 5.0, 3840)
                  else saveConfig('custom', maxSizeMB, maxWidthHeight)
                }}
                className="w-full bg-secondary/20 border border-border/25 px-2 py-1.5 text-xs outline-none focus:border-foreground/30 rounded-sm cursor-pointer font-semibold"
              >
                <option value="optimized">⚡ Adaptive (Target ~300KB WebP, Max 1600px)</option>
                <option value="high">High Optimization (Max 0.2MB, 1080px)</option>
                <option value="balanced">Balanced (Max 0.5MB, 1920px)</option>
                <option value="standard">Standard (Max 1.0MB, 1920px)</option>
                <option value="raw">Raw / Original (No Compression)</option>
                <option value="custom">Custom Settings</option>
              </select>
            </div>
            
            <div className="space-y-1">
              <label className="text-[9px] font-bold uppercase text-foreground/50 block">Max Size Limit</label>
              <div className="flex gap-1.5 items-center">
                <input
                  type="number"
                  step="0.1"
                  disabled={compressionMode === 'raw' || compressionMode === 'optimized'}
                  value={maxSizeMB}
                  onChange={(e) => saveConfig('custom', parseFloat(e.target.value) || 1.0, maxWidthHeight)}
                  className="w-20 bg-secondary/20 border border-border/25 px-2 py-1 text-xs outline-none focus:border-foreground/30 rounded-sm disabled:opacity-50 font-semibold"
                />
                <span className="text-[10px] text-foreground/50 uppercase font-semibold">MB</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Grid of uploaded images */}
      {images.length > 0 && (
        <fieldset disabled={uploading || capturing} className="grid grid-cols-3 sm:grid-cols-4 gap-3">
          {images.map((img, idx) => (
            <div key={img.r2_key + idx}>
              <div className="relative aspect-square rounded-lg overflow-hidden">
                <Image src={img.url} alt={'Photo '+(idx+1)} fill sizes="160px" className="object-cover"/>
                <button type="button" aria-label={'Remove photo '+(idx+1)} onClick={()=>removeImage(idx)}
                  className="absolute top-1 right-1 p-1.5 bg-black/75 text-white rounded-full"><X size={15}/></button>
                <button type="button" disabled={idx===0} onClick={()=>setPrimary(idx)}
                  className={`absolute bottom-1 inset-x-1 text-[11px] font-bold py-1 rounded ${idx===0?'bg-[#cdf950] text-black':'bg-black/75 text-white'}`}>
                  {idx===0?'✓ Cover':'Set cover'}
                </button>
              </div>
              <div className="flex justify-between items-center text-xs py-2">
                <button type="button" aria-label="Move earlier" disabled={!idx} onClick={()=>moveImage(idx,'up')} className="disabled:opacity-25"><ArrowUp size={14}/></button>
                <button type="button" onClick={()=>{replaceIndex.current=idx;replaceRef.current?.click()}}>Replace</button>
                <button type="button" aria-label="Move later" disabled={idx===images.length-1} onClick={()=>moveImage(idx,'down')} className="disabled:opacity-25"><ArrowDown size={14}/></button>
              </div>
            </div>
          ))}
        </fieldset>
      )}

      {/* Upload Drag/Click Zone Split */}
      <div className={`grid grid-cols-2 sm:grid-cols-3 gap-2 ${uploading ? 'pointer-events-none opacity-50' : ''}`}>
        
        {/* 1. Add photos */}
        <div
          onClick={() => fileInputRef.current?.click()}
          className="border border-dashed border-foreground/35 hover:border-foreground/60 bg-secondary/60 py-5 px-2 rounded-xl text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2"
        >
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            multiple
            accept="image/*"
            className="hidden"
          />
          <Upload className="size-9 p-2 bg-[#cdf950] text-black rounded-full" />
          <div className="space-y-0.5">
            <p className="text-xs font-bold text-foreground">
              Add photos
            </p>
            <p className="text-[11px] text-foreground/60">
              Select multiple photos
            </p>
          </div>
        </div>

        {/* 2. Take photo (Native camera capture) */}
        <div
          onClick={() => cameraInputRef.current?.click()}
          className="border border-dashed border-foreground/35 hover:border-foreground/60 bg-secondary/60 py-5 px-2 rounded-xl text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2"
        >
          <input
            type="file"
            ref={cameraInputRef}
            onChange={handleFileChange}
            accept="image/*"
            capture="environment"
            className="hidden"
          />
          <Camera className="h-5 w-5 text-foreground/40" />
          <div className="space-y-0.5">
            <p className="text-xs font-bold text-foreground">
              Take photo
            </p>
            <p className="text-[11px] text-foreground/60">
              Direct device camera
            </p>
          </div>
        </div>

        {/* 3. Multi-shot custom camera viewfinder */}
        <button
          type="button"
          onClick={openInAppCamera}
          className="col-span-2 sm:col-span-1 border border-dashed border-foreground/35 hover:border-foreground/60 bg-secondary/60 py-5 px-2 rounded-xl text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2 text-left"
        >
          <div className="relative">
            <Camera className="h-5 w-5 text-foreground/40" />
            <span className="absolute -top-1 -right-2 flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sky-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-sky-500"></span>
            </span>
          </div>
          <div className="space-y-0.5">
            <p className="text-xs font-bold text-foreground">
              Multi-shot camera
            </p>
            <p className="text-[11px] text-foreground/60">
              Capture several photos
            </p>
          </div>
        </button>
      </div>

      {/* In-App Camera Viewfinder Modal */}
      {showCameraModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/95 p-2 sm:p-4 backdrop-blur-md transition-all">
          <div className="relative flex flex-col w-full max-w-2xl max-h-[92vh] bg-secondary/10 border border-border/25 rounded-md overflow-hidden shadow-2xl">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-border/20 px-4 sm:px-6 py-3 sm:py-4 bg-background/60">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-foreground/70" />
                <span className="text-xs font-bold uppercase tracking-wider">Multi-Shot Viewfinder</span>
              </div>
              <button
                type="button"
                onClick={closeInAppCamera}
                className="p-2 rounded-full hover:bg-secondary/40 text-foreground/70 hover:text-foreground transition-colors cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Viewfinder Window */}
            <div className="relative aspect-[4/3] sm:aspect-[16/9] bg-black flex items-center justify-center overflow-hidden">
              {cameraLoading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-foreground/65">
                  <Loader2 className="h-8 w-8 animate-spin" />
                  <span className="text-[10px] font-bold uppercase tracking-widest">Waking camera device...</span>
                </div>
              )}
              
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full h-full object-cover transform scale-x-[-1] sm:scale-x-1" 
              />

              {capturing && (
                <div className="absolute inset-0 bg-white/20 animate-pulse flex items-center justify-center">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-background bg-foreground px-3 py-1.5 rounded-sm">Processing Snap...</span>
                </div>
              )}
            </div>

            {/* Footer Control Panel */}
            <div className="flex items-center justify-between border-t border-border/20 px-4 sm:px-6 py-4 bg-background/60 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <div className="text-[10px] text-foreground/50 font-bold uppercase tracking-wider">
                Snaps: <span className="text-foreground font-black text-xs">{images.length}</span>
              </div>

              {/* Shutter Button */}
              <button
                type="button"
                disabled={cameraLoading || capturing}
                onClick={capturePhoto}
                className="h-14 w-14 sm:h-16 sm:w-16 min-h-[56px] min-w-[56px] rounded-full border-4 border-foreground/30 hover:border-foreground/60 flex items-center justify-center bg-foreground text-background transition-all transform active:scale-95 disabled:opacity-40 disabled:pointer-events-none cursor-pointer shadow-lg"
                title="Capture Photo"
              >
                {capturing ? (
                  <Loader2 className="h-6 w-6 animate-spin text-background" />
                ) : (
                  <span className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-foreground border-2 border-background" />
                )}
              </button>

              <button
                type="button"
                onClick={closeInAppCamera}
                className="px-4 py-2.5 bg-foreground text-background text-xs font-bold uppercase tracking-widest hover:bg-foreground/80 transition-colors rounded-sm cursor-pointer min-h-[40px] flex items-center"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
