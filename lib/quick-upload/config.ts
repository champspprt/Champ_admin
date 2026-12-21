// Never guess among multiple admin identities, even when the first one is signed in.
export function uploadConfig(env: Record<string, string | undefined>) {
  const admins = [
    ...new Set(
      (env.ADMIN_EMAIL || '')
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean),
    ),
  ]
  const configured = env.ACS_UPLOAD_OWNER_EMAIL?.trim().toLowerCase()
  const owner = configured || (admins.length === 1 ? admins[0] : undefined)
  const deviceOnly = !env.SUPABASE_SERVICE_ROLE_KEY?.trim() && admins.length === 1
  let issue = ''
  if (!owner) issue = 'Set ACS_UPLOAD_OWNER_EMAIL to one of the admin logins and redeploy.'
  else if (!admins.includes(owner))
    issue =
      'ACS_UPLOAD_OWNER_EMAIL must match a login listed in ADMIN_EMAIL. Check the production settings and redeploy.'
  else if (!env.GOOGLE_CLIENT_ID?.trim()) issue = 'Set GOOGLE_CLIENT_ID for this deployment.'
  else if (!env.GOOGLE_CLIENT_SECRET?.trim())
    issue = 'Set GOOGLE_CLIENT_SECRET for the same Google web client.'
  else if (!deviceOnly && !env.SUPABASE_SERVICE_ROLE_KEY?.trim())
    issue = 'Sharing the connection across admins requires SUPABASE_SERVICE_ROLE_KEY.'
  else if (!!env.ACS_UPLOAD_FOLDER_ID?.trim() !== !!env.ACS_UPLOAD_SHEET_ID?.trim())
    issue = 'Set ACS_UPLOAD_FOLDER_ID and ACS_UPLOAD_SHEET_ID together.'
  else if (
    [env.ACS_UPLOAD_FOLDER_ID, env.ACS_UPLOAD_SHEET_ID].some(
      (value) => value?.trim() && !/^[\w-]+$/.test(value.trim()),
    )
  )
    issue = 'Enter only the folder and spreadsheet IDs in the upload settings, without URLs.'
  return { owner: owner && admins.includes(owner) ? owner : undefined, deviceOnly, issue }
}
