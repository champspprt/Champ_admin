import { redirect } from 'next/navigation'
import { isAdminAuthenticated } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { uploadOwner } from '@/lib/quick-upload/owner'
import QuickUpload from '@/components/quick-upload/QuickUpload'

export default async function QuickUploadPage() {
  if (!(await isAdminAuthenticated())) redirect('/admin/login')
  const {
    data: { user },
  } = await (await createClient()).auth.getUser()
  if (!user) redirect('/admin/login')
  const shared = !!uploadOwner()
  const canManage = shared && user.email?.trim().toLowerCase() === uploadOwner()
  return (
    <QuickUpload
      owner={user.id}
      shared={shared}
      canManage={canManage}
      privateReady={!!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()}
    />
  )
}
