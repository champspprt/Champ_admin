import { createAdminClient } from '@/lib/supabase/server'

export interface StorageUsage {
  bucket_id: string
  file_count: number
  total_size_bytes: number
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
