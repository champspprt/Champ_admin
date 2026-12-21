import { redirect } from 'next/navigation'
import { isAdminAuthenticated } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { uploadConfig } from '@/lib/quick-upload/config'
import QuickUpload from '@/components/quick-upload/QuickUpload'

export default async function QuickUploadPage() {
  if (!(await isAdminAuthenticated())) redirect('/admin/login')
  const {
    data: { user },
  } = await (await createClient()).auth.getUser()
  if (!user) redirect('/admin/login')
  const { owner, issue } = uploadConfig(process.env)
  return (
    <QuickUpload
      owner={user.id}
      setupIssue={issue}
      canManage={!!owner && user.email?.trim().toLowerCase() === owner}
    />
  )
}
