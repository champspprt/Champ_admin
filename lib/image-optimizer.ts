import imageCompression from 'browser-image-compression'

export interface OptimizationOptions {
  targetSizeKB?: number      // default: 300 KB
  maxWidthOrHeight?: number  // default: 1600
  minQuality?: number        // default: 0.75
  maxQuality?: number        // default: 0.85
  useWebWorker?: boolean     // default: true
}

/**
 * Helper to rename file extension
 */
function renameFileExtension(originalName: string, newExt: string): string {
  const lastDot = originalName.lastIndexOf('.')
  if (lastDot !== -1) {
    return originalName.substring(0, lastDot) + '.' + newExt
  }
  return originalName + '.' + newExt
}

/**
 * Executes a single compression pass with Web Worker -> Main Thread automatic fallback
 */
async function compressPass(
  file: File,
  maxSizeMB: number,
  maxWidthOrHeight: number,
  quality: number,
  fileType: string,
  useWebWorker: boolean
): Promise<File> {
  const options = {
    maxSizeMB,
    maxWidthOrHeight,
    useWebWorker,
    fileType: fileType as any,
    initialQuality: quality
  }

  try {
    const blob = await imageCompression(file, options)
    const ext = fileType === 'image/webp' ? 'webp' : 'jpg'
    const newName = renameFileExtension(file.name, ext)
    const mimeType = blob.type || fileType
    return new File([blob], newName, { type: mimeType })
  } catch (workerErr) {
    if (useWebWorker) {
      console.warn('Web Worker compression failed, retrying on main thread:', workerErr)
      return compressPass(file, maxSizeMB, maxWidthOrHeight, quality, fileType, false)
    }
    throw workerErr
  }
}

/**
 * Production-ready adaptive client-side image optimization pipeline.
 * - Automatically resizes images to maxWidthOrHeight (default: 1600px) maintaining aspect ratio.
 * - Converts format to modern WebP (with JPEG fallback if unsupported).
 * - Strips EXIF metadata via canvas redraw.
 * - Adapts compression quality dynamically between maxQuality (default: 85%) and minQuality (default: 75%)
 *   targeting a file size of targetSizeKB (default: 300 KB).
 * - Runs in a Web Worker with automatic main-thread fallback.
 */
export async function optimizeImage(
  file: File,
  options: OptimizationOptions = {}
): Promise<File> {
  const {
    targetSizeKB = 300,
    maxWidthOrHeight = 1600,
    minQuality = 0.75,
    maxQuality = 0.85,
    useWebWorker = true
  } = options

  // Return non-image files as-is
  if (!file.type.startsWith('image/')) {
    return file
  }

  const targetSizeMB = targetSizeKB / 1024

  try {
    let quality = maxQuality
    let lastCompressed: File | null = null
    let preferredFileType = 'image/webp'

    // Adaptive quality degradation loop (steps of 0.05)
    while (quality >= minQuality) {
      try {
        const compressed = await compressPass(
          file,
          targetSizeMB,
          maxWidthOrHeight,
          quality,
          preferredFileType,
          useWebWorker
        )

        lastCompressed = compressed

        // If compressed file meets target size (or is smaller), return immediately
        if (compressed.size <= targetSizeKB * 1024) {
          return compressed
        }
      } catch (err) {
        // If WebP is not supported by browser canvas, fall back to image/jpeg
        if (preferredFileType === 'image/webp') {
          console.warn('WebP compression failed, retrying with JPEG format:', err)
          preferredFileType = 'image/jpeg'
          continue
        }
        throw err
      }

      // Decrement quality by 0.05
      quality = Math.round((quality - 0.05) * 100) / 100
    }

    // Return the lowest quality (minQuality) version if still slightly larger than targetSizeKB
    return lastCompressed || file
  } catch (err) {
    console.error('Adaptive optimization failed, running basic compression fallback:', err)
    try {
      const fallbackBlob = await imageCompression(file, {
        maxSizeMB: targetSizeMB,
        maxWidthOrHeight,
        useWebWorker: false
      })
      const ext = fallbackBlob.type === 'image/webp' ? 'webp' : 'jpg'
      const fallbackName = renameFileExtension(file.name, ext)
      return new File([fallbackBlob], fallbackName, { type: fallbackBlob.type || file.type })
    } catch (finalErr) {
      console.error('Basic compression fallback failed:', finalErr)
      return file
    }
  }
}
