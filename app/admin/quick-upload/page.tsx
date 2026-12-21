import { redirect } from 'next/navigation'
import { getAdminUser } from '@/lib/auth'
import { uploadSettings } from '@/lib/quick-upload/settings'
import QuickUpload from '@/components/quick-upload/QuickUpload'

export default async function QuickUploadPage() {
  const user = await getAdminUser()
  if (!user) redirect('/admin/login')
  const { settings, issue } = await uploadSettings(user.email)
  return <QuickUpload owner={user.id} setupIssue={issue} settings={settings} />
}
