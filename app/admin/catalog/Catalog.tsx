'use client'
import Script from 'next/script'
import Link from 'next/link'
import { useRef, useState } from 'react'
import { authorize } from '@/lib/quick-upload/google'
import { draft, rows, sheetId, type Lookup } from '@/lib/catalog'
import { optimizeImage } from '@/lib/image-optimizer'

async function google(path: string, token: string) {
  const res = await fetch('https://www.googleapis.com/' + path, {
    headers: { Authorization: 'Bearer ' + token },
  })
  if (!res.ok) throw Error('Google ' + res.status + ' — check file access and reconnect.')
  return res
}
async function save(row: string[], files: string[], token: string) {
  const form = new FormData()
  row.forEach((value) => form.append('cell', value))
  let bytes = 0
  for (const id of files) {
    const res = await google('drive/v3/files/' + id + '?alt=media', token)
    const blob = await res.blob()
    if (!/^image\/(png|jpeg|webp)$/.test(blob.type) || blob.size > 30 * 1024 * 1024)
      throw Error('Use JPEG, PNG or WebP up to 30 MB.')
    const photo = await optimizeImage(
      new File([blob], id + '.' + blob.type.slice(6), { type: blob.type }),
    )
    bytes += photo.size
    if (bytes > 4000000) throw Error('Optimized images exceed 4 MB. Reduce photos and retry.')
    form.append('photo', photo)
  }
  const res = await fetch('/api/admin/catalog', { method: 'POST', body: form })
  const result = await res.json()
  if (!res.ok) throw Error(result.error || 'Could not save draft')
  return result
}
type Props = {
  clientId: string
  brands: Lookup[]
  categories: Lookup[]
  existing: Record<string, string>
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'Try again')
export default function Catalog({ clientId, brands, categories, existing }: Props) {
  const token = useRef('')
  const [link, setLink] = useState('')
  const [data, setData] = useState<string[][]>([])
  const [selected, select] = useState<number[]>([])
  const [saved, setSaved] = useState(existing)
  const [feedback, report] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState(false)
  const [notice, tell] = useState('')
  const items = data.map((row) => draft(row, brands, categories))
  const ids = items.map((item) => item.product.slug)
  const blocked = items.map(({ validId, issues, product }, i) =>
    !validId
      ? 'Check Product ID'
      : ids.indexOf(ids[i]) !== ids.lastIndexOf(ids[i])
        ? 'Repeated ID in sheet'
        : saved[product.slug]
          ? 'Already imported'
          : issues.includes('Invalid image link')
            ? 'Fix Drive link'
            : '',
  )
  const eligible = items.flatMap((_, i) => (blocked[i] ? [] : [i]))
  async function preview() {
    setBusy(true)
    tell('')
    select([])
    setData([])
    report({})
    try {
      const id = sheetId(link)
      token.current = await authorize(clientId, true)
      const res = await google(
        'sheets/v4/spreadsheets/' + id + '/values/Products!A:Z?valueRenderOption=UNFORMATTED_VALUE',
        token.current,
      )
      const parsed = rows((await res.json()).values || [])
      setData(parsed)
      tell(parsed.length + ' products found')
    } catch (e) {
      tell(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function importSelected() {
    setBusy(true)
    let count = 0
    for (const i of selected) {
      tell('Importing ' + data[i][0])
      try {
        const result = await save(data[i], items[i].files, token.current)
        setSaved((prev) => ({ ...prev, [ids[i]]: result.id }))
        report((prev) => ({ ...prev, [i]: result.existing ? 'Already imported' : 'Draft saved' }))
        select((prev) => prev.filter((x) => x !== i))
        if (!result.existing) count++
      } catch (e) {
        report((prev) => ({ ...prev, [i]: message(e) }))
      }
    }
    tell(count + ' new drafts saved. Review each item before publishing.')
    setBusy(false)
  }
  const button =
    'rounded-lg px-4 py-3 bg-foreground text-background font-semibold disabled:opacity-40'
  return (
    <section className="mx-auto max-w-3xl space-y-5 pb-20">
      <Script src="https://accounts.google.com/gsi/client" />
      <h1 className="text-3xl font-bold">Catalog import</h1>
      <p>
        Paste a Products sheet link. Google will request read access to all Drive files. Only this
        sheet and selected product photos are fetched.
      </p>
      <p className="text-sm">
        Missing or invalid prices default to ₹999, conditions to Good and names to the Product ID.
        New category and brand names are added when you save drafts. Leave the cell empty or use
        “None” when a name is unknown. Check spelling before importing.
      </p>
      <input
        aria-label="Google Sheet URL"
        className="w-full border rounded-lg p-3"
        placeholder="Google Sheet URL"
        disabled={busy}
        value={link}
        onChange={(e) => {
          setLink(e.target.value)
          setData([])
          select([])
          tell('')
        }}
      />
      {clientId ? (
        <button className={button} disabled={!link || busy} onClick={preview}>
          Connect Google & preview
        </button>
      ) : (
        <p>Set GOOGLE_CLIENT_ID in Vercel.</p>
      )}
      <p role="status">{notice}</p>
      {!!data.length && (
        <div className="flex items-center justify-between gap-3">
          <button
            disabled={busy}
            className="underline"
            onClick={() => select(selected.length === eligible.length ? [] : eligible)}
          >
            {selected.length === eligible.length ? 'Clear selection' : 'Select all'}
          </button>
          <button className={button} disabled={busy || !selected.length} onClick={importSelected}>
            Save drafts ({selected.length})
          </button>
        </div>
      )}
      {items.map(({ product: p, issues, additions, files }, i) => (
        <article key={i} className="rounded-xl border p-4 space-y-2 break-words">
          <label className="flex gap-3 font-bold">
            <input
              type="checkbox"
              disabled={busy || !!blocked[i]}
              checked={selected.includes(i)}
              onChange={(e) =>
                select(e.target.checked ? [...selected, i] : selected.filter((x) => x !== i))
              }
            />
            {p.title} · ₹{p.price}
          </label>
          <p className="text-sm">
            {[
              data[i][0],
              data[i][7],
              data[i][6],
              p.size,
              p.color,
              p.condition,
              files.length + ' photos',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {!blocked[i] && Object.entries(additions).map(([field, name]) => (
            <p key={field} className="text-sm text-muted-foreground">New {field} on save · {name}</p>
          ))}
          {issues.length > 0 && (
            <p className="text-amber-700 dark:text-amber-300">Review — {issues.join(', ')}</p>
          )}
          <p>
            {feedback[i] || blocked[i]}{' '}
            {saved[p.slug] && (
              <Link className="underline" href={'/admin/products/' + saved[p.slug] + '/edit'}>
                Edit product
              </Link>
            )}
          </p>
        </article>
      ))}
    </section>
  )
}
