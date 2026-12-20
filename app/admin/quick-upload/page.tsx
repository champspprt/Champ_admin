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
  const scriptMode = !!(process.env.ACS_SCRIPT_URL || process.env.ACS_SCRIPT_SECRET)
  return (
    <QuickUpload
      owner={user.id}
      scriptMode={scriptMode}
      remember={!scriptMode && !!process.env.GOOGLE_CLIENT_SECRET}
      fixedFolder={process.env.ACS_UPLOAD_FOLDER_ID?.trim() || ''}
      fixedSheet={process.env.ACS_UPLOAD_SHEET_ID?.trim() || ''}
      clientId={scriptMode ? '' : process.env.GOOGLE_CLIENT_ID || ''}
      pickerKey={scriptMode ? '' : process.env.GOOGLE_PICKER_KEY || ''}
    />
  )
}
