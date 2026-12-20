import { redirect } from 'next/navigation'
import { isAdminAuthenticated } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import QuickUpload from '@/components/quick-upload/QuickUpload'

export default async function QuickUploadPage() {
  if (!(await isAdminAuthenticated())) redirect('/admin/login')
  const {
    data: { user },
  } = await (await createClient()).auth.getUser()
  if (!user) redirect('/admin/login')
  return (
    <QuickUpload
      owner={user.id}
      clientId={process.env.GOOGLE_CLIENT_ID || ''}
      pickerKey={process.env.GOOGLE_PICKER_KEY || ''}
    />
  )
}
