import { isAdminAuthenticated } from '@/lib/auth'
import { blobKey, mediaUrl, savePhoto } from '@/lib/catalog-media'
import type { NextRequest } from 'next/server'

export async function POST(req: NextRequest) {
  if (req.headers.get('origin') !== req.nextUrl.origin || !(await isAdminAuthenticated()))
    return new Response(null, { status: 403 })
  try {
    const name = await savePhoto(Buffer.from(await req.arrayBuffer()))
    return Response.json({ r2_key: blobKey(name), url: mediaUrl(req.nextUrl.origin, name) })
  } catch {
    return Response.json({ error: 'Private upload failed. Check the image and Blob store.' }, { status: 400 })
  }
}
