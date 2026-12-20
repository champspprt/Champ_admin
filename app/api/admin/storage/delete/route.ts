import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { isAdminAuthenticated } from '@/lib/auth'

export const revalidate = 0

export async function POST(request: Request) {
  const isAuth = await isAdminAuthenticated()
  if (!isAuth) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  try {
    const { keys } = await request.json()
    if (!keys || !Array.isArray(keys) || keys.length === 0) {
      return NextResponse.json({ error: 'Missing or invalid keys parameter' }, { status: 400 })
    }

    const supabase = await createAdminClient()
    const bucketName = process.env.SUPABASE_STORAGE_BUCKET || 'product-images'

    const { data, error } = await supabase.storage
      .from(bucketName)
      .remove(keys)

    if (error) {
      console.error('Error deleting files from Supabase Storage:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true, deleted: data })
  } catch (err: any) {
    console.error('Storage files delete error:', err)
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 })
  }
}
