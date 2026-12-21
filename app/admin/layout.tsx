import { isAdminAuthenticated } from '@/lib/auth'
import AdminSidebar from '@/components/admin/AdminSidebar'

interface AdminLayoutProps {
  children: React.ReactNode
}

export default async function AdminLayout({ children }: AdminLayoutProps) {
  const isAuth = await isAdminAuthenticated()

  // If not authenticated, render child directly (e.g. login page)
  if (!isAuth) {
    return <div className="min-h-dvh bg-background flex flex-col">{children}</div>
  }

  return <AdminSidebar>{children}</AdminSidebar>
}
