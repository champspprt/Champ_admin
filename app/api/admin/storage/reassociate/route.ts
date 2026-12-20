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
    const { type, id, newKey, newUrl } = await request.json()

    if (!type || !id || !newKey || !newUrl) {
      return NextResponse.json({ error: 'Missing parameters' }, { status: 400 })
    }

    const supabase = await createAdminClient()

    if (type === 'product_image') {
      const { error } = await supabase
        .from('product_images')
        .update({
          r2_key: newKey,
          url: newUrl
        })
        .eq('id', id)

      if (error) throw error
    } else if (type === 'hero_slide') {
      const { error } = await supabase
        .from('hero_slides')
        .update({
          image: newUrl
        })
        .eq('id', id)

      if (error) throw error
    } else {
      return NextResponse.json({ error: 'Invalid reference type' }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (err: any) {
    console.error('Reassociation database error:', err)
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 })
  }
}
