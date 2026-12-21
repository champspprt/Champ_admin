import { redirect } from 'next/navigation'
import { isAdminAuthenticated } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { cookies } from 'next/headers'
import { uploadConfig } from '@/lib/quick-upload/config'
import { googleCookie } from '@/lib/quick-upload/session'
import OwnerSettings from '@/components/quick-upload/OwnerSettings'

export default async function UploadSettingsPage() {
  if (!(await isAdminAuthenticated())) redirect('/admin/login')
  const {
    data: { user },
  } = await (await createClient()).auth.getUser()
  const { owner, deviceOnly, issue } = uploadConfig(process.env)
  if (!owner || user?.email?.trim().toLowerCase() !== owner) redirect('/admin/quick-upload')
  return (
    <OwnerSettings
      clientId={process.env.GOOGLE_CLIENT_ID?.trim() || ''}
      deviceOnly={deviceOnly}
      setupIssue={issue}
      canReuse={(await cookies()).has(googleCookie)}
    />
  )
}
