import { redirect } from 'next/navigation'
import { isAdminAuthenticated } from '@/lib/auth'
import { adminGetDashboardProducts } from '@/lib/data/admin-products'
import { adminGetWaitlist } from '@/lib/data/waitlist'
import AdminDashboardClient from '@/components/admin/AdminDashboardClient'

export const revalidate = 0

export default async function AdminDashboard() {
  const isAuth = await isAdminAuthenticated()
  if (!isAuth) {
    redirect('/admin/login')
  }

  const [products, waitlist] = await Promise.all([
    adminGetDashboardProducts(),
    adminGetWaitlist(),
  ])

  const currencySymbol = process.env.NEXT_PUBLIC_CURRENCY_SYMBOL || '₹'

  return (
    <AdminDashboardClient
      initialProducts={products}
      waitlist={waitlist}
      currencySymbol={currencySymbol}
    />
  )
}
