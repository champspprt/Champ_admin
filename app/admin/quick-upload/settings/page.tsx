import { redirect } from 'next/navigation'
import { isAdminAuthenticated } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { uploadOwner } from '@/lib/quick-upload/owner'
import OwnerSettings from '@/components/quick-upload/OwnerSettings'

export default async function UploadSettingsPage() {
  if (!(await isAdminAuthenticated())) redirect('/admin/login')
  const {
    data: { user },
  } = await (await createClient()).auth.getUser()
  if (!uploadOwner() || user?.email?.trim().toLowerCase() !== uploadOwner())
    redirect('/admin/quick-upload')
  return <OwnerSettings clientId={process.env.GOOGLE_CLIENT_ID || ''} />
}
