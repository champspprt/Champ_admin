import 'server-only'
import { createAdminClient } from '@/lib/supabase/server'
import { formats, uploadName } from './google'
import { privateBucket, type Media } from './private'

export class IntakeError extends Error {}

export async function intakeStore(create = false) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim())
    throw new IntakeError(
      'Set SUPABASE_SERVICE_ROLE_KEY on the admin server to enable private uploads.',
    )
  const { storage } = await createAdminClient()
  let { data } = await storage.getBucket(privateBucket)
  if (!data && create) {
    await storage.createBucket(privateBucket, {
      public: false,
      fileSizeLimit: 30 * 1024 * 1024,
      allowedMimeTypes: Object.keys(formats),
    })
    data = (await storage.getBucket(privateBucket)).data
  }
  if (data?.public !== false)
    throw new IntakeError(
      'Private intake storage is unavailable. Check the private bucket and service key.',
    )
  return storage.from(privateBucket)
}

export async function intakeBatch(action: 'begin' | 'finish', code: string, files: Media[]) {
  const store = await intakeStore(action === 'begin')
  const names = files.map((f, i) => uploadName(f.type, i))
  const { data } = await store.list(code, { limit: 100 })
  if (!data) throw new IntakeError('Cannot check uploaded files. Retry this product.')
  if (data.some((obj) => !names.includes(obj.name)))
    throw new IntakeError('Another upload already uses this product ID.')
  const urls = await Promise.all(
    names.map(async (name, i) => {
      const saved = data.find((item) => item.name === name)
      if (saved) {
        if (
          Number(saved.metadata?.size) !== files[i].size ||
          saved.metadata?.mimetype !== files[i].type
        )
          throw new IntakeError('File conflict. Check the saved files before retrying.')
        return null
      }
      if (action === 'finish') throw new IntakeError('Some files are missing. Retry this product.')
      const result = await store.createSignedUploadUrl(code + '/' + name, { upsert: false })
      if (!result.data)
        throw new IntakeError('Cannot prepare private upload. Check storage permissions.')
      return result.data.signedUrl
    }),
  )
  return action === 'begin' ? { urls } : { names }
}
