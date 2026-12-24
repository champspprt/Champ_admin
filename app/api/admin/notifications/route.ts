import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getAdminUser } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/server'
import { loadPipelineSnapshot } from '@/lib/quick-upload/pipeline-snapshot'
import { readNotificationSeen, writeNotificationSeen } from '@/lib/quick-upload/pipeline'
import { stages, track } from '@/lib/quick-upload/tracking'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const seenPayload = z.object({
  seen: z.record(z.string().max(120), z.string().max(40)),
})

export async function GET() {
  const user = await getAdminUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const db = await createAdminClient()
  const [snapshot, state] = await Promise.all([
    loadPipelineSnapshot(user.id),
    readNotificationSeen(db, user.id),
  ])

  const tracked = track(snapshot, [])
  const items = tracked.slice(0, 30).map((row) => ({
    code: row.code,
    title: row.product?.title || row.catalog?.title || row.pipeline?.title || '',
    stage: row.stage,
    label: stages[row.stage],
    issue: row.issue || row.stuckHint || '',
    sourceDevice: row.sourceDevice || '',
    productId: row.product?.id || '',
    created: row.created,
  }))

  return NextResponse.json(
    {
      items,
      seen: state.tableReady ? state.seen : null,
      warnings: snapshot.warnings,
      checkedAt: snapshot.checkedAt ?? Date.now(),
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  )
}

export async function PATCH(request: Request) {
  const user = await getAdminUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const { seen } = seenPayload.parse(await request.json())
    const db = await createAdminClient()
    const saved = await writeNotificationSeen(db, user.id, seen)
    return NextResponse.json({ ok: saved })
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }
}
