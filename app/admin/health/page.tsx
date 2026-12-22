import { redirect } from 'next/navigation'
import { isAdminAuthenticated } from '@/lib/auth'
import HealthMonitor from '@/components/admin/HealthMonitor'

export const dynamic = 'force-dynamic'

export default async function AdminHealthPage() {
  const isAuth = await isAdminAuthenticated()
  if (!isAuth) {
    redirect('/admin/login')
  }

  return <HealthMonitor />
}
