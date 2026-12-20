import { createClient, createAdminClient } from '@/lib/supabase/server'
import { type Brand } from '@/types'

export async function getBrands(): Promise<Brand[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('brands')
    .select('*')
    .order('name', { ascending: true })

  if (error) {
    console.error('Error fetching brands:', error)
    return []
  }

  return data || []
}

export async function createBrand(
  name: string
): Promise<{ data: Brand | null; error: string | null }> {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
  
  const supabase = await createAdminClient()
  const { data, error } = await supabase
    .from('brands')
    .insert({ name, slug })
    .select()
    .single()

  if (error) {
    return { data: null, error: error.message }
  }

  return { data: data as Brand, error: null }
}
