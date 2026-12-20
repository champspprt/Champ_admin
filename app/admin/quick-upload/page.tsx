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
      remember={!shared && !!process.env.GOOGLE_CLIENT_SECRET}
      fixedFolder={process.env.ACS_UPLOAD_FOLDER_ID?.trim() || ''}
      fixedSheet={process.env.ACS_UPLOAD_SHEET_ID?.trim() || ''}
      clientId={shared && !canManage ? '' : process.env.GOOGLE_CLIENT_ID || ''}
      pickerKey={shared ? '' : process.env.GOOGLE_PICKER_KEY || ''}
    />
  )
}
