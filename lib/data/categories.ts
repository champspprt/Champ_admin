import { createClient, createAdminClient } from '@/lib/supabase/server'
import { type Category } from '@/types'

export async function getCategories(): Promise<Category[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .order('name', { ascending: true })

  if (error) {
    console.error('Error fetching categories:', error)
    return []
  }

  return data || []
}

export async function createCategory(
  name: string,
  description?: string | null
): Promise<{ data: Category | null; error: string | null }> {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
  
  const supabase = await createAdminClient()
  const { data, error } = await supabase
    .from('categories')
    .insert({ name, slug, description: description || null })
    .select()
    .single()

  if (error) {
    return { data: null, error: error.message }
  }

  return { data: data as Category, error: null }
}
