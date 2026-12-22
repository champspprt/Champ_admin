import { list } from '@vercel/blob'
import { createAdminClient } from '@/lib/supabase/server'

export interface StorageUsage {
  bucket_id: string
  file_count: number
  total_size_bytes: number
}

export interface VercelBlobUsage {
  configured: boolean
  totalBytes: number
  fileCount: number
  catalogBytes: number
  catalogCount: number
  inboxBytes: number
  inboxCount: number
  truncated: boolean
  error?: string
}

export async function adminGetStorageUsage(): Promise<StorageUsage[]> {
  try {
    const supabase = await createAdminClient()
    const { data, error } = await supabase.rpc('get_storage_usage')

    if (error) {
      console.error('Error fetching storage usage:', error)
      return []
    }

    return (data as StorageUsage[]) || []
  } catch (err) {
    console.error('Unexpected error fetching storage usage:', err)
    return []
  }
}

export async function adminGetVercelBlobUsage(): Promise<VercelBlobUsage> {
  const empty: VercelBlobUsage = {
    configured: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
    totalBytes: 0,
    fileCount: 0,
    catalogBytes: 0,
    catalogCount: 0,
    inboxBytes: 0,
    inboxCount: 0,
    truncated: false,
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return empty
  }

  try {
    let cursor: string | undefined
    let pages = 0
    const maxPages = 25 // Bounded at 25,000 blobs so dashboard stays responsive

    while (pages < maxPages) {
      const page = await list({ cursor, limit: 1000 })
      for (const blob of page.blobs) {
        const size = Number(blob.size || 0)
        empty.totalBytes += size
        empty.fileCount += 1
        if (blob.pathname.startsWith('catalog-inbox/')) {
          empty.inboxBytes += size
          empty.inboxCount += 1
        } else {
          empty.catalogBytes += size
          empty.catalogCount += 1
        }
      }
      pages += 1
      if (!page.hasMore || !page.cursor) break
      cursor = page.cursor
      if (pages === maxPages) empty.truncated = true
    }

    return empty
  } catch (err) {
    console.error('Error fetching Vercel Blob usage:', err)
    return {
      ...empty,
      error: err instanceof Error ? err.message : 'Could not fetch Vercel Blob usage.',
    }
  }
}
