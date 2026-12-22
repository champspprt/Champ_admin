import { NextResponse } from 'next/server'
import { get } from '@vercel/blob'
import { isAdminAuthenticated } from '@/lib/auth'
import { filePattern } from '@/lib/catalog-media'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const path = searchParams.get('path') || ''

  // Strictly allow only catalog WebP files (prevents path traversal / arbitrary blob reads)
  if (!path.startsWith('catalog/') || !filePattern.test(path.slice('catalog/'.length))) {
    return new NextResponse('Invalid path', { status: 400 })
  }

  try {
    const result = await get(path, { access: 'private' })
    if (!result?.stream) {
      return new NextResponse('Not found', { status: 404 })
    }

    return new NextResponse(result.stream, {
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (err) {
    console.error('Vercel Blob preview error:', err)
    return new NextResponse('Failed to load image', { status: 500 })
  }
}
