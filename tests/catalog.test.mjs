import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draft, rows, columns, sheetId } from '../lib/catalog.ts'
const row = [
  'ACS-1',
  'https://drive.google.com/file/d/photo/view',
  'https://drive.google.com/open?id=two\nhttps://drive.google.com/file/d/photo/view',
  'Shirt',
  '',
  'S',
  'Shirt',
  'Sample',
  'Good',
  'Blue',
  'Cotton',
]
test('mobile links, reordered headers and missing trailing cells', () => {
  assert.equal(sheetId('https://docs.google.com/spreadsheets/u/0/d/abc/htmlview'), 'abc')
  assert.throws(() => sheetId('https://example.com/d/abc'))
  assert.deepEqual(rows([columns.slice().reverse(), row.slice().reverse()]), [row])
  assert.equal(rows([columns, ['A']])[0][10], '')
  assert.throws(() => rows([['Product ID']]))
  assert.throws(() => rows([[...columns, 'Sync Status'], [...row, 'PENDING']]), /ACS Sync/)
})
test('draft defaults, cover first, unique photos and matched brand', () => {
  const a = draft(row, [{ name: 'sample', id: 'brand' }], [])
  assert.deepEqual(a.files, ['photo', 'two'])
  assert.equal(a.product.brand_id, 'brand')
  assert.equal(a.product.category_id, null)
  assert.equal(a.product.price, 999)
  assert.equal(a.product.status, 'draft')
  assert.ok(a.issues.includes('Price (INR)'))
})
test('incomplete rows remain drafts and unsafe links are flagged', () => {
  const a = draft(rows([columns, ['ACS-1', 'https://evil.example/file/d/a']])[0], [], [])
  assert.equal(a.product.title, 'ACS-1')
  assert.equal(a.product.size, null)
  assert.ok(a.issues.includes('Invalid image link'))
  assert.equal(a.files.length, 0)
})
test('prices and stable duplicate key', () => {
  const copy = row.slice()
  copy[4] = '₹1,299.50'
  copy[3] = 'New title'
  const a = draft(copy, [], [])
  assert.equal(a.product.slug, draft(row, [], []).product.slug)
  assert.equal(a.product.price, 1299.5)
  copy[0] = ''
  assert.equal(draft(copy, [], []).validId, false)
})

test('ignore missing values and placeholders without creating fake catalog labels', () => {
  for (const name of ['', '  ', 'None', 'n/A', ' NULL ', '-', 'Unknown', 'https://invalid.example', '=SUM(A1)']) {
    const cells = row.slice()
    cells[6] = cells[7] = name
    const { product, additions } = draft(cells, [], [])
    assert.equal(product.brand_id, null)
    assert.equal(product.category_id, null)
    assert.deepEqual(additions,{})
  }
  const cells = row.slice()
  cells[7] = '  aLLeN   solly '
  const mapped = draft(cells, [{name:'Allen Solly',id:'original'}], [])
  assert.equal(mapped.product.brand_id,'original')
  assert.deepEqual(mapped.additions, {category:'Shirt'})
})
