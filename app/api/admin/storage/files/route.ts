import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { isAdminAuthenticated } from '@/lib/auth'

export const revalidate = 0

// Helper to extract storage key from full image URL
function getStorageKeyFromUrl(url: string, bucketName: string = 'product-images'): string | null {
  if (!url) return null
  const marker = `/${bucketName}/`
  const index = url.indexOf(marker)
  if (index !== -1) {
    return decodeURIComponent(url.substring(index + marker.length))
  }
  return null
}

export async function GET() {
  const isAuth = await isAdminAuthenticated()
  if (!isAuth) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  try {
    const supabase = await createAdminClient()
    const bucketName = process.env.SUPABASE_STORAGE_BUCKET || 'product-images'
    const folderPath = 'products'

    // 1. List files in the 'products' folder in storage
    const { data: storageFiles, error: listError } = await supabase.storage
      .from(bucketName)
      .list(folderPath, {
        limit: 200,
        offset: 0,
        sortBy: { column: 'created_at', order: 'desc' }
      })

    if (listError) {
      console.error('Error listing storage files:', listError)
      return NextResponse.json({ error: listError.message }, { status: 500 })
    }

    // 2. Fetch active keys from product_images table
    const { data: dbProductImages, error: dbImgError } = await supabase
      .from('product_images')
      .select('id, product_id, r2_key')

    if (dbImgError) {
      console.error('Error fetching product images from DB:', dbImgError)
      return NextResponse.json({ error: dbImgError.message }, { status: 500 })
    }

    // 3. Fetch active slide images from hero_slides table
    const { data: dbHeroSlides, error: dbSlideError } = await supabase
      .from('hero_slides')
      .select('id, image')

    if (dbSlideError) {
      console.error('Error fetching hero slides from DB:', dbSlideError)
      return NextResponse.json({ error: dbSlideError.message }, { status: 500 })
    }

    // 4. Build set of active keys in use
    const activeKeys = new Set<string>()

    if (dbProductImages) {
      dbProductImages.forEach((img: any) => {
        if (img.r2_key) activeKeys.add(img.r2_key)
      })
    }

    if (dbHeroSlides) {
      dbHeroSlides.forEach((slide: any) => {
        if (slide.image) {
          const key = getStorageKeyFromUrl(slide.image, bucketName)
          if (key) activeKeys.add(key)
        }
      })
    }

    // 5. Build public URL creator helper
    const { data: publicUrlData } = supabase.storage
      .from(bucketName)
      .getPublicUrl('')

    const baseUrl = publicUrlData.publicUrl.endsWith('/')
      ? publicUrlData.publicUrl
      : publicUrlData.publicUrl + '/'

    // 6. Map files and check if orphaned
    const files = (storageFiles || [])
      .filter((file: any) => file.name !== '.emptyFolderPlaceholder') // Ignore empty folders placeholders
      .map((file: any) => {
        const fileKey = `${folderPath}/${file.name}`
        const isOrphaned = !activeKeys.has(fileKey)
        const url = `${baseUrl}${fileKey}`

        let reference: any = null
        if (!isOrphaned) {
          const matchingImg = dbProductImages?.find((img: any) => img.r2_key === fileKey)
          if (matchingImg) {
            reference = {
              type: 'product_image',
              id: matchingImg.id,
              parent_id: matchingImg.product_id
            }
          } else {
            const matchingSlide = dbHeroSlides?.find((slide: any) => {
              const k = getStorageKeyFromUrl(slide.image, bucketName)
              return k === fileKey
            })
            if (matchingSlide) {
              reference = {
                type: 'hero_slide',
                id: matchingSlide.id
              }
            }
          }
        }

        return {
          name: file.name,
          key: fileKey,
          size: file.metadata?.size || 0,
          mimetype: file.metadata?.mimetype || 'image/jpeg',
          created_at: file.created_at,
          url,
          isOrphaned,
          reference
        }
      })

    return NextResponse.json({ files })
  } catch (err: any) {
    console.error('Storage files list error:', err)
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 })
  }
}
