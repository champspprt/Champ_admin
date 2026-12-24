import { redirect } from 'next/navigation'
import { getAdminUser } from '@/lib/auth'
import { loadPipelineSnapshot } from '@/lib/quick-upload/pipeline-snapshot'
import Tracker from './Tracker'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

export default async function Page() {
  const user = await getAdminUser()
  if (!user) redirect('/admin/login')
  const snapshot = await loadPipelineSnapshot(user.id)
  return <Tracker key={user.id} owner={user.id} snapshot={snapshot} />
}
