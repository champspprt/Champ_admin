import { NextResponse } from 'next/server'
import { isAdminAuthenticated } from '@/lib/auth'

export const revalidate = 0

export async function GET(request: Request) {
  const isAuth = await isAdminAuthenticated()
  if (!isAuth) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const url = searchParams.get('url')

  if (!url) {
    return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 })
  }

  try {
    const source = new URL(url)
    const project = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!)
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'product-images'
    if (source.origin !== project.origin ||
        !source.pathname.startsWith(`/storage/v1/object/public/${bucket}/`)) {
      return NextResponse.json({ error: 'Expected a product storage URL' }, { status: 400 })
    }
    const res = await fetch(source, { redirect: 'error' })
    if (!res.ok) throw new Error('Failed to fetch resource')

    const blob = await res.blob()
    const headers = new Headers()
    
    // Pass along content type header
    const contentType = res.headers.get('Content-Type') || 'image/jpeg'
    if (!/^image\/(jpeg|png|webp|gif|avif|heic)(;|$)/i.test(contentType)) {
      return new NextResponse('Unsupported image type', { status: 415 })
    }
    headers.set('X-Content-Type-Options', 'nosniff')
    headers.set('Content-Type', contentType)
    
    return new NextResponse(blob, { headers })
  } catch (err: any) {
    console.error('Image proxy error:', err)
    return NextResponse.json({ error: err.message || 'Failed to proxy image' }, { status: 500 })
  }
}
