import { NextResponse } from 'next/server'
import { isAdminAuthenticated } from '@/lib/auth'
import { adminUpdateProduct, adminDeleteProduct } from '@/lib/data/admin-products'
import { recordPipelineEvent } from '@/lib/quick-upload/pipeline'

export const revalidate = 0

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function PATCH(request: Request, { params }: RouteParams) {
  const isAuth = await isAdminAuthenticated()
  if (!isAuth) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  const { id } = await params

  try {
    const body = await request.json()
    const { data, error } = await adminUpdateProduct(id, body)
    
    if (error) {
      return NextResponse.json({ error }, { status: 400 })
    }

    if (data?.slug?.startsWith('catalog-')) {
      await recordPipelineEvent({
        code: data.slug,
        stage: data.status,
        title: data.title || null,
        product_id: data.id,
        last_error: null,
      })
    }

    return NextResponse.json(data)
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 })
  }
}

export async function DELETE(request: Request, { params }: RouteParams) {
  const isAuth = await isAdminAuthenticated()
  if (!isAuth) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  const { id } = await params

  try {
    const { error } = await adminDeleteProduct(id)
    
    if (error) {
      return NextResponse.json({ error }, { status: 400 })
    }
    
    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 })
  }
}
