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
    const { filename, contentType, existingKey } = await request.json()
    if (!filename || !contentType) {
      return NextResponse.json({ error: 'Missing filename or contentType' }, { status: 400 })
    }

    const fileKey = existingKey || `products/${crypto.randomUUID()}-${filename}`

    const supabase = await createAdminClient()
    const bucketName = process.env.SUPABASE_STORAGE_BUCKET || 'product-images'

    const { data, error } = await supabase.storage
      .from(bucketName)
      .createSignedUploadUrl(fileKey)

    if (error) {
      console.error('Supabase signed URL error:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const { data: publicUrlData } = supabase.storage
      .from(bucketName)
      .getPublicUrl(fileKey)

    return NextResponse.json({
      uploadUrl: data.signedUrl,
      fileUrl: publicUrlData.publicUrl,
      r2Key: fileKey,
      isMock: false
    })
  } catch (err: any) {
    console.error('Upload signature error:', err)
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 })
  }
}
