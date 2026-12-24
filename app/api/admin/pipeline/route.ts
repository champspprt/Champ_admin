import { NextResponse } from 'next/server'
import { getAdminUser } from '@/lib/auth'
import { loadPipelineSnapshot } from '@/lib/quick-upload/pipeline-snapshot'
import { stages, track } from '@/lib/quick-upload/tracking'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function GET() {
  const user = await getAdminUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const snapshot = await loadPipelineSnapshot(user.id)
  const tracked = track(snapshot, [])

  const counts = {
    total: tracked.length,
    uploading: 0,
    gemini: 0,
    sheet: 0,
    draft: 0,
    live: 0,
    issue: 0,
  }

  for (const row of tracked) {
    if (row.stage === 'uploading' || row.stage === 'queued') counts.uploading++
    else if (row.stage === 'new' || row.stage === 'processing' || row.stage === 'uploaded') counts.gemini++
    else if (
      row.stage === 'reviewed' ||
      row.stage === 'catalog' ||
      row.stage === 'catalog_pending' ||
      row.stage === 'catalog_ready' ||
      row.stage === 'catalog_syncing'
    ) counts.sheet++
    else if (row.stage === 'draft') counts.draft++
    else if (row.stage === 'available' || row.stage === 'reserved' || row.stage === 'sold') counts.live++
    else if (row.stage === 'issue') counts.issue++
  }

  const recent = tracked.slice(0, 10).map((row) => ({
    code: row.code,
    title: row.product?.title || row.catalog?.title || row.pipeline?.title || '',
    stage: row.stage,
    label: stages[row.stage],
    sourceDevice: row.sourceDevice || '',
    photoCount:
      row.upload?.photos ??
      row.pipeline?.photo_count ??
      0,
    hasVoice: row.upload?.voice ?? Boolean(row.pipeline?.has_voice),
    issue: row.issue || '',
    stuckHint: row.stuckHint || '',
    productId: row.product?.id || '',
    productSlug: row.product?.slug || '',
    folderUrl: row.folderUrl || '',
    updatedAt: row.updatedAt || row.created,
  }))

  return NextResponse.json(
    {
      snapshot,
      counts,
      recent,
      checkedAt: snapshot.checkedAt ?? Date.now(),
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  )
}
