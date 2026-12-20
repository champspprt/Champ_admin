import { redirect, notFound } from 'next/navigation'
import { isAdminAuthenticated } from '@/lib/auth'
import { privateFiles, productCode } from '@/lib/quick-upload/private'
import { intakeStore } from '@/lib/quick-upload/private-store'

async function readFiles(code: string, offset: number) {
  const store = await intakeStore()
  const { data } = await store.list(code, {
    limit: 51,
    offset,
    sortBy: { column: 'name', order: code ? 'asc' : 'desc' },
  })
  if (!data) throw Error()
  if (!code)
    return {
      more: data.length === 51,
      items: data
        .slice(0, 50)
        .filter((item) => productCode.test(item.name))
        .map(({ name }) => ({ name, url: privateFiles + '?code=' + name })),
    }
  const paths = data
    .filter((item) => /^(main|extra-\d{2}|voice)\.[a-z0-9]+$/.test(item.name))
    .map((item) => code + '/' + item.name)
  if (!paths.length) return { more: false, items: [] }
  const signed = await store.createSignedUrls(paths, 300)
  if (!signed.data) throw Error()
  return {
    more: false,
    items: signed.data.map((item) => {
      if (!item.signedUrl || !item.path) throw Error()
      return { name: item.path.split('/').at(-1)!, url: item.signedUrl }
    }),
  }
}

export default async function FilesPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; page?: string }>
}) {
  if (!(await isAdminAuthenticated())) redirect('/admin/login')
  const { code = '', page = '1' } = await searchParams
  if ((code && !productCode.test(code)) || !/^[1-9]\d{0,4}$/.test(page)) notFound()
  const result = await readFiles(code, code ? 0 : (Number(page) - 1) * 50).catch(() => null)
  return (
    <section className="max-w-2xl mx-auto space-y-5">
      <a href={code ? privateFiles : '/admin/quick-upload'} className="text-sm underline">
        ← {code ? 'Private files' : 'Quick upload'}
      </a>
      <h1 className="text-2xl font-bold">{code || 'Private files'}</h1>
      <p className="text-sm">
        {code
          ? 'Links expire in 5 minutes. Reload for fresh links.'
          : 'Private Supabase folders may include incomplete uploads. Check the original device for pending items.'}
      </p>
      {!result ? (
        <p>Storage is unavailable or no private uploads have been started.</p>
      ) : !result.items.length ? (
        <p>No files found.</p>
      ) : (
        <div className="divide-y divide-border">
          {result.items.map((item) => (
            <a
              key={item.name}
              className="block py-4 underline"
              href={item.url}
              target={code ? '_blank' : undefined}
              rel="noreferrer"
            >
              {item.name}
            </a>
          ))}
        </div>
      )}
      {!code && (
        <div className="flex justify-between">
          {Number(page) > 1 && <a href={privateFiles + '?page=' + (Number(page) - 1)}>Previous</a>}
          {result?.more && <a href={privateFiles + '?page=' + (Number(page) + 1)}>Next</a>}
        </div>
      )}
    </section>
  )
}
