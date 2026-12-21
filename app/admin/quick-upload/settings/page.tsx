import { redirect } from 'next/navigation'
import { getAdminUser } from '@/lib/auth'
import { scriptConfig } from '@/lib/quick-upload/script'
import { uploadSettings } from '@/lib/quick-upload/settings'
import OwnerSettings from '@/components/quick-upload/OwnerSettings'

export default async function UploadSettingsPage() {
  const user = await getAdminUser()
  if (!user) redirect('/admin/login?next=upload-settings')
  if (scriptConfig(process.env)) redirect('/admin/quick-upload')
  const { settings, issue } = await uploadSettings(user.email)
  if (settings) return <OwnerSettings {...settings} />

  return (
    <section className="max-w-lg mx-auto space-y-5">
      <a href="/admin/quick-upload" className="text-sm underline">
        ← Quick upload
      </a>
      <h1 className="text-3xl font-bold">Drive &amp; Sheets settings</h1>
      <p className="break-all">Signed into ACS Admin as {user.email}</p>
      <p role="alert" className="rounded-xl border border-red-400 p-4">
        {issue ||
          'This admin can upload products. Only the designated upload owner can manage the Google connection.'}
      </p>
      <p>
        Use the admin login assigned to ACS_UPLOAD_OWNER_EMAIL. This may be different from the
        Google account that owns the Drive files.
      </p>
      <p>Queued products stay in the original browser under the admin login that captured them.</p>
    </section>
  )
}
