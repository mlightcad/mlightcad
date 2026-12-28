import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { expect, test } from '@playwright/test'

import { uploadFixture } from '../helpers/fileUpload'

type Dxf = Array<string | number>

const line = (x: number, y: number, x2: number, y2: number): Dxf => [
  0,
  'LINE',
  8,
  0,
  10,
  x,
  20,
  y,
  11,
  x2,
  21,
  y2
]
const insert = (name: string, x = 0, y = 0): Dxf => [
  0,
  'INSERT',
  8,
  0,
  2,
  name,
  10,
  x,
  20,
  y
]
const block = (name: string, content: Dxf): Dxf => [
  0,
  'BLOCK',
  8,
  0,
  2,
  name,
  70,
  0,
  10,
  0,
  20,
  0,
  ...content,
  0,
  'ENDBLK',
  8,
  0
]

let tempDir: string

test.beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cad-count-'))
})

test.afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

test('COUNTLIST ignores circular inserts and counts every nested level', async ({
  page
}) => {
  const blocks: Dxf = [
    ...block('PART', line(0, 0, 10, 0)),
    ...block('PAIR', [...insert('PART'), ...insert('PART', 20)]),
    ...block('SELF', [
      ...insert('SELF'),
      ...insert('SELF'),
      ...insert('SELF'),
      ...insert('PART'),
      ...line(0, 0, 0, 10)
    ]),
    ...block('A', [...insert('B'), ...line(0, 0, 10, 0)]),
    ...block('B', [...insert('A'), ...line(0, 5, 10, 5)]),
    ...block('DEEP20', line(0, 0, 10, 0))
  ]
  for (let level = 19; level >= 1; level--) {
    blocks.push(...block(`DEEP${level}`, insert(`DEEP${level + 1}`)))
  }

  const file = path.join(tempDir, 'count-nested-blocks.dxf')
  fs.writeFileSync(
    file,
    [
      0,
      'SECTION',
      2,
      'BLOCKS',
      ...blocks,
      0,
      'ENDSEC',
      0,
      'SECTION',
      2,
      'ENTITIES',
      ...insert('PAIR'),
      ...insert('SELF', 30),
      ...insert('A', 60),
      ...insert('DEEP1', 90),
      0,
      'ENDSEC',
      0,
      'EOF',
      ''
    ].join('\n')
  )

  let viewerModuleUrl: string | undefined
  page.on('request', request => {
    if (
      /cad-simple-viewer\/(src\/index\.ts|dist\/cad-simple-viewer\.js)/.test(
        request.url()
      )
    ) {
      viewerModuleUrl = request.url()
    }
  })

  await page.goto('/')
  await uploadFixture(page, file, { accessMode: 'Write' })
  await expect(page.locator('.ml-cad-container')).toBeVisible({
    timeout: 30_000
  })
  await expect.poll(() => viewerModuleUrl).toBeTruthy()
  await expect
    .poll(
      () =>
        page.evaluate(async url => {
          const mod = await import(/* @vite-ignore */ url)
          const db = mod.AcApDocManager.instance.curDocument?.database
          return db?.tables.blockTable.getAt('DEEP20') != null
        }, viewerModuleUrl!),
      { timeout: 30_000 }
    )
    .toBe(true)

  await page.evaluate(async url => {
    const mod = await import(/* @vite-ignore */ url)
    mod.AcApDocManager.instance.sendStringToExecute('COUNTLIST')
  }, viewerModuleUrl!)

  const palette = page.locator('.ml-count-list')
  await expect(palette).toBeVisible()

  const counts = async () =>
    palette.locator('.el-table__body-wrapper tbody tr').evaluateAll(rows =>
      Object.fromEntries(
        rows.map(row => {
          const cells = Array.from(row.querySelectorAll('td')).map(
            cell => cell.textContent?.trim() ?? ''
          )
          return [cells[0], Number(cells[1])]
        })
      )
    )

  await expect
    .poll(counts)
    .toMatchObject({
      PAIR: 1,
      PART: 3,
      SELF: 1,
      A: 1,
      B: 1,
      DEEP1: 1,
      DEEP20: 1
    })
  expect(Object.keys(await counts())).toHaveLength(25)

  await palette.getByRole('textbox').fill('DEEP20')
  await expect.poll(counts).toEqual({ DEEP20: 1 })
})
