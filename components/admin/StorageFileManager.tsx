'use client'

import { useState, useEffect } from 'react'
import Image from 'next/image'
import { RefreshCw, Trash2, CheckCircle2, AlertTriangle, Eye, Loader2, HardDrive, Zap, X, ArrowRight } from 'lucide-react'
import { toast } from 'sonner'
import imageCompression from 'browser-image-compression'
import { optimizeImage } from '@/lib/image-optimizer'

interface StorageFile {
  name: string
  key: string
  size: number
  mimetype: string
  created_at: string
  url: string
  isOrphaned: boolean
  reference: {
    type: 'product_image' | 'hero_slide'
    id: string
    parent_id?: string
  } | null
}

function formatBytes(bytes: number, decimals = 2) {
  if (bytes === 0) return '0 Bytes'
  const k = 1024
  const dm = decimals < 0 ? 0 : decimals
  const sizes = ['Bytes', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i]
}

export default function StorageFileManager() {
  const [files, setFiles] = useState<StorageFile[]>([])
  const [loading, setLoading] = useState(true)
  const [deleting, setDeleting] = useState(false)
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())

  // Recompress Modal States
  const [recompressFile, setRecompressFile] = useState<StorageFile | null>(null)
  const [recompressing, setRecompressing] = useState(false)
  const [recSizeMB, setRecSizeMB] = useState<number>(0.3)
  const [recDimension, setRecDimension] = useState<number>(1600)
  
  // Real-time Preview States
  const [compressedBlob, setCompressedBlob] = useState<Blob | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [preparingPreview, setPreparingPreview] = useState(false)
  const [activeMobilePreviewTab, setActiveMobilePreviewTab] = useState<'original' | 'optimized'>('optimized')

  const fetchFiles = async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/storage/files')
      if (!res.ok) throw new Error('Failed to fetch storage files')
      const data = await res.json()
      setFiles(data.files || [])
      setSelectedKeys(new Set())
    } catch (err: any) {
      console.error(err)
      toast.error(err.message || 'Failed to load storage files')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchFiles()
  }, [])

  // Clean up object URL memory leak on change/unmount
  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl)
      }
    }
  }, [previewUrl])

  // Run local compression to generate real-time comparison preview inside the modal
  const generatePreview = async (file: StorageFile, sizeLimit: number, dimensionLimit: number) => {
    setPreparingPreview(true)
    try {
      // 1. Download image blob through proxy
      const proxyUrl = `/api/admin/storage/proxy?url=${encodeURIComponent(file.url)}`
      const proxyRes = await fetch(proxyUrl)
      if (!proxyRes.ok) throw new Error('Proxy error: Cannot read source file data')

      const blob = await proxyRes.blob()
      
      // 2. Convert to File
      const imgFile = new File([blob], file.name, { type: file.mimetype })

      // 3. Compress locally (converting to WebP)
      const compressedFile = await optimizeImage(imgFile, {
        targetSizeKB: sizeLimit * 1024,
        maxWidthOrHeight: dimensionLimit,
        minQuality: 0.75,
        maxQuality: 0.85,
        useWebWorker: true
      })
      
      // 4. Create object URL for preview
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      
      setCompressedBlob(compressedFile)
      setPreviewUrl(URL.createObjectURL(compressedFile))
    } catch (err: any) {
      console.error(err)
      toast.error(err.message || 'Failed to prepare optimization preview')
    } finally {
      setPreparingPreview(false)
    }
  }

  // Regenerate preview whenever the file modal is loaded or options change
  useEffect(() => {
    if (recompressFile) {
      generatePreview(recompressFile, recSizeMB, recDimension)
    } else {
      setCompressedBlob(null)
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      setPreviewUrl(null)
    }
  }, [recompressFile, recSizeMB, recDimension])

  const handleToggleSelect = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  const handleSelectAllOrphaned = () => {
    const orphanedKeys = files.filter((f) => f.isOrphaned).map((f) => f.key)
    setSelectedKeys(new Set(orphanedKeys))
    if (orphanedKeys.length > 0) {
      toast.success(`Selected all ${orphanedKeys.length} orphaned files`)
    } else {
      toast.info('No orphaned files found to select')
    }
  }

  const handleClearSelection = () => {
    setSelectedKeys(new Set())
  }

  const handleDeleteSelected = async () => {
    const keysArray = Array.from(selectedKeys)
    if (keysArray.length === 0) return

    const confirmMessage = `Are you sure you want to permanently delete these ${keysArray.length} file(s) from Supabase Storage? This action CANNOT be undone.`
    if (!confirm(confirmMessage)) return

    setDeleting(true)
    const toastId = toast.loading(`Deleting ${keysArray.length} file(s)...`)

    try {
      const res = await fetch('/api/admin/storage/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys: keysArray })
      })

      if (!res.ok) {
        const errData = await res.json()
        throw new Error(errData.error || 'Failed to delete files')
      }

      toast.success('Selected files permanently deleted', { id: toastId })
      
      setFiles((prev) => prev.filter((file) => !selectedKeys.has(file.key)))
      setSelectedKeys(new Set())
    } catch (err: any) {
      console.error(err)
      toast.error(err.message || 'Deletion failed', { id: toastId })
    } finally {
      setDeleting(false)
    }
  }

  const handleApplyOptimization = async () => {
    if (!recompressFile || !compressedBlob) return
    setRecompressing(true)
    const toastId = toast.loading('Uploading optimized image to storage...')

    try {
      // Rename name to webp
      const renameToWebp = (name: string): string => {
        const lastDot = name.lastIndexOf('.')
        if (lastDot !== -1) {
          return name.substring(0, lastDot) + '.webp'
        }
        return name + '.webp'
      }
      
      const webpName = renameToWebp(recompressFile.name)

      // 1. Get signed upload URL for a NEW key (ensures it matches existing auth uploads, no RLS block!)
      const uploadRes = await fetch('/api/admin/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: webpName,
          contentType: 'image/webp'
        })
      })

      if (!uploadRes.ok) throw new Error('Failed to request upload signature')
      const uploadData = await uploadRes.json()

      // 2. Upload compressed file to storage
      const putRes = await fetch(uploadData.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': compressedBlob.type },
        body: compressedBlob
      })

      if (!putRes.ok) throw new Error('Failed to upload image blob')

      // 3. Update database record associations
      if (recompressFile.reference) {
        toast.loading('Swapping references in database...', { id: toastId })
        const dbRes = await fetch('/api/admin/storage/reassociate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: recompressFile.reference.type,
            id: recompressFile.reference.id,
            newKey: uploadData.r2Key,
            newUrl: uploadData.fileUrl
          })
        })

        if (!dbRes.ok) {
          const dbErr = await dbRes.json()
          throw new Error(dbErr.error || 'Failed to update database link')
        }
      }

      toast.success('Optimization applied successfully! Old image is now orphaned.', { id: toastId })
      setRecompressFile(null)
      fetchFiles()
    } catch (err: any) {
      console.error(err)
      toast.error(err.message || 'Optimization swap failed', { id: toastId })
    } finally {
      setRecompressing(false)
    }
  }

  const totalOrphanedSize = files
    .filter((f) => f.isOrphaned)
    .reduce((sum, f) => sum + f.size, 0)

  const orphanedCount = files.filter((f) => f.isOrphaned).length

  return (
    <div className="space-y-6">
      {/* File Explorer Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-border/25 pb-4 pt-4">
        <div>
          <h2 className="text-sm font-black uppercase tracking-wider flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-foreground/75" />
            Bucket Files Explorer
          </h2>
          <p className="text-[10px] text-foreground/45 uppercase tracking-widest font-bold">
            Preview, check references, and purge unwanted media assets
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            onClick={fetchFiles}
            disabled={loading}
            className="p-2 border border-border/30 rounded-sm hover:bg-secondary/40 text-foreground/60 transition-colors disabled:opacity-50 cursor-pointer"
            title="Refresh Files"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {orphanedCount > 0 && (
            <button
              onClick={handleSelectAllOrphaned}
              disabled={loading || deleting}
              className="px-3 py-2 border border-amber-500/25 bg-amber-500/5 hover:bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] font-black uppercase tracking-wider rounded-sm transition-all cursor-pointer"
            >
              Select All Orphaned ({orphanedCount})
            </button>
          )}

          {selectedKeys.size > 0 && (
            <>
              <button
                onClick={handleClearSelection}
                className="px-3 py-2 border border-border/30 text-[10px] font-black uppercase tracking-wider rounded-sm hover:bg-secondary/40 transition-colors cursor-pointer"
              >
                Clear ({selectedKeys.size})
              </button>
              <button
                onClick={handleDeleteSelected}
                disabled={deleting}
                className="px-3 py-2 bg-destructive text-white hover:bg-destructive/90 text-[10px] font-black uppercase tracking-wider rounded-sm flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
              >
                {deleting ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Trash2 className="h-3 w-3" />
                )}
                Delete Selected ({selectedKeys.size})
              </button>
            </>
          )}
        </div>
      </div>

      {/* Orphan Alert Banner */}
      {orphanedCount > 0 && (
        <div className="border border-amber-500/20 bg-amber-500/5 p-4 rounded-sm flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-500 flex-shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="text-xs font-black uppercase tracking-wider text-amber-600 dark:text-amber-400">
              Orphaned Storage Detected
            </h4>
            <p className="text-[11px] text-foreground/70 leading-relaxed">
              We identified <span className="font-bold">{orphanedCount} file(s)</span> occupying <span className="font-bold">{formatBytes(totalOrphanedSize)}</span> of space that are no longer referenced by any catalog products or slides. You can safely purge them.
            </p>
          </div>
        </div>
      )}

      {/* Grid of Files */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-foreground/50">
          <Loader2 className="h-8 w-8 animate-spin" />
          <span className="text-[10px] font-bold uppercase tracking-widest">Loading bucket explorer...</span>
        </div>
      ) : files.length === 0 ? (
        <div className="py-20 border border-dashed border-border/30 rounded-sm text-center bg-secondary/5">
          <p className="text-xs text-foreground/45 uppercase font-bold tracking-widest">No storage files detected</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
          {files.map((file) => {
            const isSelected = selectedKeys.has(file.key)
            return (
              <div
                key={file.key}
                onClick={() => handleToggleSelect(file.key)}
                className={`group relative aspect-[3/4] border rounded-sm overflow-hidden flex flex-col justify-end cursor-pointer transition-all duration-300 select-none shadow-[0_0_15px_rgba(255,255,255,0.03)] hover:shadow-[0_0_22px_rgba(255,255,255,0.06)] ${
                  isSelected
                    ? 'border-foreground shadow-lg scale-[0.98]'
                    : file.isOrphaned
                    ? 'border-amber-500/20 bg-amber-500/5 hover:border-amber-500/50'
                    : 'border-white/10 bg-secondary/5 hover:border-white/20'
                }`}
              >
                {/* Image */}
                <Image
                  src={file.url}
                  alt={file.name}
                  fill
                  sizes="(max-w-7xl) 15vw, 25vw"
                  className="object-cover transition-transform duration-500 group-hover:scale-105"
                />

                {/* Selection indicator overlay */}
                <div className={`absolute top-2 right-2 h-4 w-4 border rounded-sm flex items-center justify-center transition-all ${
                  isSelected 
                    ? 'bg-foreground border-foreground text-background' 
                    : 'bg-background/80 border-border/40 text-transparent'
                }`}>
                  <CheckCircle2 className="h-3 w-3 fill-current" />
                </div>

                {/* Footer Overlay Details */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/70 to-transparent p-2 text-white space-y-1 z-10">
                  <p className="text-[9px] font-bold truncate tracking-wide" title={file.name}>
                    {file.name.substring(37)}
                  </p>
                  
                  <div className="flex justify-between items-center text-[8px] text-zinc-400 font-semibold">
                    <span>{formatBytes(file.size)}</span>
                    <span>
                      {new Date(file.created_at).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric'
                      })}
                    </span>
                  </div>

                  {/* Status Badge & Mobile Recompress Button */}
                  <div className="pt-0.5 flex justify-between items-center">
                    {file.isOrphaned ? (
                      <span className="inline-block bg-amber-500/90 text-zinc-950 text-[7px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-sm">
                        Orphaned
                      </span>
                    ) : (
                      <span className="inline-block bg-zinc-800 text-zinc-300 text-[7px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-sm">
                        In Use
                      </span>
                    )}

                    {!file.isOrphaned && file.mimetype.startsWith('image/') && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setRecompressFile(file)
                        }}
                        className="md:hidden p-1 bg-white/20 rounded-sm hover:bg-white/35 transition-colors cursor-pointer text-white"
                        title="Recompress / Optimize"
                      >
                        <Zap className="h-3 w-3 text-amber-400 fill-amber-400" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Hover overlay actions (Desktop) */}
                <div className="absolute inset-0 bg-background/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 p-2 z-20">
                  <a
                    href={file.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="p-2 bg-background text-foreground rounded-full hover:bg-foreground hover:text-background shadow-md transition-colors"
                    title="View Full Size"
                  >
                    <Eye className="h-4 w-4" />
                  </a>

                  {!file.isOrphaned && file.mimetype.startsWith('image/') && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setRecompressFile(file)
                      }}
                      className="p-2 bg-background text-foreground rounded-full hover:bg-foreground hover:text-background shadow-md transition-colors cursor-pointer"
                      title="Recompress & Optimize"
                    >
                      <Zap className="h-4 w-4 text-amber-500" />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Side-by-Side Recompression & Preview Modal */}
      {recompressFile && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-background border border-border/25 w-full max-w-2xl p-4 sm:p-6 rounded-sm space-y-5 relative shadow-2xl max-h-[92vh] overflow-y-auto my-auto z-10">
            <button
              onClick={() => setRecompressFile(null)}
              disabled={recompressing}
              className="absolute top-4 right-4 p-2 hover:bg-secondary/40 rounded-sm text-foreground/60 hover:text-foreground cursor-pointer disabled:opacity-50 min-h-[36px] min-w-[36px] flex items-center justify-center"
            >
              <X className="h-5 w-5" />
            </button>

            <div>
              <h3 className="text-xs font-black uppercase tracking-wider flex items-center gap-2 text-amber-500">
                <Zap className="h-4 w-4 fill-amber-500" />
                Retroactive Image Optimization & Swap
              </h3>
              <p className="text-[10px] text-foreground/45 uppercase tracking-widest font-bold mt-0.5">
                Compare sizing previews and swap references safely
              </p>
            </div>

            {/* Sizing Adjusters */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4 border-b border-border/10 pb-4">
              <div className="space-y-1">
                <label className="text-[9px] font-bold uppercase tracking-wider text-foreground/60 block">
                  Target Max Size
                </label>
                <select
                  value={recSizeMB}
                  disabled={recompressing || preparingPreview}
                  onChange={(e) => setRecSizeMB(parseFloat(e.target.value))}
                  className="w-full bg-secondary/20 border border-border/25 px-2.5 py-2 text-sm sm:text-xs outline-none focus:border-foreground/40 rounded-sm cursor-pointer font-semibold min-h-[38px]"
                >
                  <option value={0.1}>High Optimization (0.1 MB)</option>
                  <option value={0.3}>Optimal Compression (0.3 MB)</option>
                  <option value={0.5}>Balanced (0.5 MB)</option>
                  <option value={1.0}>Standard Limit (1.0 MB)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[9px] font-bold uppercase tracking-wider text-foreground/60 block">
                  Max Width/Height
                </label>
                <select
                  value={recDimension}
                  disabled={recompressing || preparingPreview}
                  onChange={(e) => setRecDimension(parseInt(e.target.value))}
                  className="w-full bg-secondary/20 border border-border/25 px-2.5 py-2 text-sm sm:text-xs outline-none focus:border-foreground/40 rounded-sm cursor-pointer font-semibold min-h-[38px]"
                >
                  <option value={1600}>1600px (Adaptive Standard)</option>
                  <option value={1080}>1080px (Optimal Mobile)</option>
                  <option value={1920}>1920px (Desktop Full HD)</option>
                  <option value={2560}>2560px (Retina / 2K)</option>
                </select>
              </div>
            </div>

            {/* Mobile Tab Switcher */}
            <div className="flex md:hidden items-center p-1 bg-secondary/15 rounded-sm border border-border/15">
              <button
                type="button"
                onClick={() => setActiveMobilePreviewTab('original')}
                className={`flex-1 py-2 text-[10px] font-bold uppercase tracking-wider rounded-sm transition-all min-h-[36px] ${
                  activeMobilePreviewTab === 'original'
                    ? 'bg-foreground text-background font-black shadow-xs'
                    : 'text-foreground/60'
                }`}
              >
                Original ({formatBytes(recompressFile.size)})
              </button>
              <button
                type="button"
                onClick={() => setActiveMobilePreviewTab('optimized')}
                className={`flex-1 py-2 text-[10px] font-bold uppercase tracking-wider rounded-sm transition-all min-h-[36px] ${
                  activeMobilePreviewTab === 'optimized'
                    ? 'bg-amber-500 text-zinc-950 font-black shadow-xs'
                    : 'text-foreground/60'
                }`}
              >
                Optimized ({compressedBlob ? formatBytes(compressedBlob.size) : '...'})
              </button>
            </div>

            {/* Side-by-Side Preview Container */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 min-h-[220px] items-stretch">
              {/* Original Preview */}
              <div className={`border border-border/15 p-3 rounded-sm justify-between space-y-3 bg-secondary/5 ${
                activeMobilePreviewTab === 'original' ? 'flex flex-col' : 'hidden md:flex md:flex-col'
              }`}>
                <div>
                  <h4 className="text-[10px] font-black uppercase tracking-wider text-foreground/55">Original Image</h4>
                  <span className="text-[9px] font-bold text-foreground/45 block">Size: {formatBytes(recompressFile.size)}</span>
                </div>
                
                <div className="relative aspect-[4/3] w-full bg-zinc-950 rounded-sm overflow-hidden border border-border/10 flex items-center justify-center">
                  <Image
                    src={recompressFile.url}
                    alt="Original preview"
                    fill
                    className="object-contain"
                  />
                </div>
              </div>

              {/* Optimized Preview */}
              <div className={`border border-border/15 p-3 rounded-sm justify-between space-y-3 bg-secondary/5 relative ${
                activeMobilePreviewTab === 'optimized' ? 'flex flex-col' : 'hidden md:flex md:flex-col'
              }`}>
                {preparingPreview ? (
                  <div className="absolute inset-0 bg-background/80 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-foreground/50 z-10">
                    <Loader2 className="h-6 w-6 animate-spin" />
                    <span className="text-[9px] font-black uppercase tracking-widest">Optimizing preview...</span>
                  </div>
                ) : null}

                <div>
                  <div className="flex justify-between items-center">
                    <h4 className="text-[10px] font-black uppercase tracking-wider text-amber-500">Optimized Image</h4>
                    {compressedBlob && recompressFile.size > compressedBlob.size && (
                      <span className="bg-green-500/10 text-green-500 text-[8px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-sm border border-green-500/10">
                        -{((1 - compressedBlob.size / recompressFile.size) * 100).toFixed(1)}% Saved
                      </span>
                    )}
                  </div>
                  <span className="text-[9px] font-bold text-foreground/45 block">
                    Size: {compressedBlob ? formatBytes(compressedBlob.size) : 'Calculating...'}
                  </span>
                </div>

                <div className="relative aspect-[4/3] w-full bg-zinc-950 rounded-sm overflow-hidden border border-border/10 flex items-center justify-center">
                  {previewUrl ? (
                    <Image
                      src={previewUrl}
                      alt="Optimized preview"
                      fill
                      className="object-contain"
                    />
                  ) : (
                    <span className="text-[10px] text-foreground/35 uppercase">Calculating preview...</span>
                  )}
                </div>
              </div>
            </div>

            {/* Reference info message */}
            {recompressFile.reference && (
              <div className="p-3 border border-border/20 bg-secondary/10 rounded-sm text-[11px] leading-relaxed">
                <span className="font-bold text-foreground/70 uppercase block text-[9px] tracking-wider mb-1">
                  Database Association Info
                </span>
                Will swap DB reference mapping for{' '}
                <span className="font-bold uppercase">
                  {recompressFile.reference.type === 'product_image' ? 'Product Image' : 'Hero Slide background'}
                </span>{' '}
                (ID: <code className="font-mono bg-secondary/20 px-1 py-0.5 rounded-sm text-[10px]">{recompressFile.reference.id}</code>) to use the new optimized file URL.
                <span className="text-foreground/45 block mt-1 font-semibold">
                  * Note: The old image file remains in storage and becomes "Orphaned". You can delete it manually from the explorer.
                </span>
              </div>
            )}

            {/* Actions */}
            <div className="flex justify-end gap-2 pt-2 border-t border-border/10">
              <button
                type="button"
                disabled={recompressing || preparingPreview}
                onClick={() => setRecompressFile(null)}
                className="px-4 py-2 border border-border/30 text-xs font-bold uppercase tracking-widest rounded-sm hover:bg-secondary/40 transition-colors disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyOptimization}
                disabled={recompressing || preparingPreview || !compressedBlob}
                className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-zinc-950 text-xs font-bold uppercase tracking-widest rounded-sm flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
              >
                {recompressing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Uploading Swap...
                  </>
                ) : (
                  <>
                    <Zap className="h-3.5 w-3.5 fill-current" />
                    Confirm & Apply
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
