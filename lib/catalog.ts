export const columns = [
  'Product ID',
  'Main Image (Edited)',
  'Extra Images',
  'Product Name',
  'Price (INR)',
  'Size',
  'Category',
  'Brand',
  'Condition',
  'Primary Color',
  'Description',
]
export type Lookup = { name: string; id: string }
export function sheetId(link: string) {
  const match = link
    .trim()
    .match(/^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]+)(?:[/?#]|$)/)
  if (!match) throw Error('Enter a Google Sheets link.')
  return match[1]
}
export function rows(values: unknown[][]) {
  const [headers, ...body] = values
  const indices = columns.map((name) => headers?.findIndex((h) => String(h).trim() === name) ?? -1)
  if (indices.includes(-1))
    throw Error('Missing columns — ' + columns.filter((_, i) => indices[i] < 0).join(', '))
  return body
    .map((row) => indices.map((i) => String(row[i] ?? '').trim()))
    .filter((row) => row.some(Boolean))
}
export function draft(row: string[], brands: Lookup[], categories: Lookup[]) {
  const [id, main, extra, name, raw, size, category, brand, state, color, description] = row
  const issues = columns.filter((_, i) => i !== 2 && !row[i])
  const lookup = (items: Lookup[], value: string) => {
    const found = items.find((x) => x.name.trim().toLowerCase() === value.toLowerCase())
    if (value && !found) issues.push('Unmatched ' + value)
    return found?.id ?? null
  }
  const amount = raw.replace(/^₹\s*/, '')
  const valid = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amount)
  const n = Number(amount.replaceAll(',', ''))
  const priced = valid && n > 0 && n < 100000000
  if (raw && !priced) issues.push('Price (INR)')
  const condition = (['new', 'excellent', 'good', 'fair'] as const).find(
    (x) => x === state.toLowerCase(),
  )
  if (!condition && state) issues.push('Condition: ' + state)
  const ids = new Set<string>()
  for (const link of [main, ...extra.split(/[\s,;]+/)].filter(Boolean)) {
    const match = link.match(
      /^https:\/\/drive\.google\.com\/(?:file\/d\/|(?:open|uc)\?id=)([\w-]+)(?:[/?&#]|$)/,
    )
    if (match) ids.add(match[1])
    else issues.push('Invalid image link')
  }
  const product = {
    slug: 'catalog-' + id.toLowerCase(),
    title: name || id,
    price: priced ? n : 999,
    size: size || null,
    category_id: lookup(categories, category),
    brand_id: lookup(brands, brand),
    condition: condition ?? 'good',
    color: color || null,
    description: description || null,
    status: 'draft' as const,
  }
  return { product, issues, files: [...ids], validId: /^[\w-]{1,120}$/.test(id) }
}
