import { cleanProductFiles } from '@/lib/data/admin-products'
import { isAdminAuthenticated } from '@/lib/auth'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function PATCH(request: Request) {
  try {
    const supabase = await createClient()

    if (!await isAdminAuthenticated()) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const { ids, status } = body

    if (!ids || !Array.isArray(ids) || ids.length === 0 || !status) {
      return NextResponse.json(
        { error: 'Invalid payload. "ids" array and "status" are required.' },
        { status: 400 }
      )
    }

    const { error: updateError } = await supabase
      .from('products')
      .update({ status, updated_at: new Date().toISOString() })
      .in('id', ids)

    if (updateError) {
      console.error('Bulk update error:', updateError)
      return NextResponse.json({ error: updateError.message }, { status: 500 })
    }

    return NextResponse.json({ success: true, count: ids.length, status })
  } catch (err: any) {
    console.error('Bulk update error:', err)
    return NextResponse.json(
      { error: err.message || 'Internal server error' },
      { status: 500 }
    )
  }
}

export async function DELETE(request: Request) {
  try {
    const supabase = await createClient()

    if (!await isAdminAuthenticated()) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const { ids } = body

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json(
        { error: 'Invalid payload. "ids" array is required.' },
        { status: 400 }
      )
    }

    const { data: images, error: imageError } = await supabase
      .from('product_images').select('r2_key').in('product_id', ids)
    if (imageError) throw imageError
    const { error: deleteError } = await supabase
      .from('products')
      .delete()
      .in('id', ids)

    if (deleteError) {
      console.error('Bulk delete error:', deleteError)
      return NextResponse.json({ error: deleteError.message }, { status: 500 })
    }

    await cleanProductFiles(supabase, images.map(row => row.r2_key).filter(key => key?.startsWith('blob:')))
    return NextResponse.json({ success: true, count: ids.length })
  } catch (err: any) {
    console.error('Bulk delete error:', err)
    return NextResponse.json(
      { error: err.message || 'Internal server error' },
      { status: 500 }
    )
  }
}
