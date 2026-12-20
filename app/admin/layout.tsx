import { redirect } from 'next/navigation'
import { isAdminAuthenticated } from '@/lib/auth'
import AdminSidebar from '@/components/admin/AdminSidebar'

interface AdminLayoutProps {
  children: React.ReactNode
}

export default async function AdminLayout({ children }: AdminLayoutProps) {
  const isAuth = await isAdminAuthenticated()

  // If not authenticated, we just render the child (e.g. login page)
  if (!isAuth) {
    return <div className="min-h-screen bg-background flex flex-col">{children}</div>
  }

  return (
    <div className="admin-ui min-h-screen bg-background text-foreground">
      <AdminSidebar />

      {/* Main Admin Area */}
      <main className="store-width py-7 md:py-10">
        {children}
      </main>
    </div>
  )
}
