import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'

import { expect, type Page, test } from '@playwright/test'

import { uploadFixture } from '../helpers/fileUpload'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
/** Blocks and layers with explicit ACI colours (red/green/…). */
const fixturePath = path.resolve(
  currentDir,
  '..',
  'fixtures',
  'block-color.dxf'
)

/** Decodes every Flate stream in a PDF and returns the concatenated text. */
function pdfContentText(bytes: Buffer): string {
  const text = bytes.toString('latin1')
  const parts: string[] = []
  const streamRe = /stream\r?\n/g
  let match: RegExpExecArray | null
  while ((match = streamRe.exec(text))) {
    const start = match.index + match[0].length
    const end = text.indexOf('endstream', start)
    if (end < 0) break
    const raw = bytes.subarray(start, end)
    try {
      parts.push(inflateSync(raw).toString('latin1'))
    } catch {
      parts.push(raw.toString('latin1'))
    }
    streamRe.lastIndex = end + 'endstream'.length
  }
  return parts.join('\n')
}

/** Stroke colour operators (`r g b RG`) found in the page content. */
function strokeColors(content: string): string[] {
  return [...content.matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) RG\b/g)].map(
    m => `${m[1]} ${m[2]} ${m[3]}`
  )
}

/** Page sizes from every `/MediaBox`, including compressed object streams. */
function pageSizes(bytes: Buffer): { width: number; height: number }[] {
  const boxes = pdfContentText(bytes).matchAll(
    /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g
  )
  return [...boxes].map(m => ({ width: Number(m[1]), height: Number(m[2]) }))
}

async function exportPdfFromDialog(
  page: Page,
  options: { color?: string; orientation?: string }
): Promise<Buffer> {
  const commandLine = page.locator('input[placeholder="Type command"]')
  await commandLine.click()
  await commandLine.fill('cpdf')
  await page.keyboard.press('Enter')

  const dialog = page.locator('.ml-pdf-export-dialog')
  await expect(dialog).toBeVisible()
  if (options.color) {
    await dialog.getByLabel('Color', { exact: true }).selectOption({
      label: options.color
    })
  }
  if (options.orientation) {
    await dialog.getByRole('radio', { name: options.orientation }).check()
  }

  const downloadPromise = page.waitForEvent('download', { timeout: 60_000 })
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  const download = await downloadPromise
  const file = await download.path()
  return readFile(file)
}

test.describe('Export PDF dialog', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await uploadFixture(page, fixturePath)
    await expect(page.locator('.ml-cad-container')).toBeVisible({
      timeout: 30_000
    })
    await page.waitForTimeout(2000)
  })

  test('Color keeps entity colours', async ({ page }) => {
    const bytes = await exportPdfFromDialog(page, { color: 'Color' })
    const colors = strokeColors(pdfContentText(bytes))
    expect(colors.length).toBeGreaterThan(0)
    expect(colors.some(c => c !== '0 0 0' && c !== '1 1 1')).toBe(true)
  })

  test('Monochrome paints all linework black', async ({ page }) => {
    const bytes = await exportPdfFromDialog(page, { color: 'Monochrome' })
    const colors = strokeColors(pdfContentText(bytes))
    expect(colors.length).toBeGreaterThan(0)
    expect(colors.every(c => c === '0 0 0')).toBe(true)
  })

  for (const orientation of ['Landscape', 'Portrait']) {
    test(`${orientation} orients every page`, async ({ page }) => {
      const sizes = pageSizes(await exportPdfFromDialog(page, { orientation }))
      expect(sizes.length).toBeGreaterThan(0)
      for (const { width, height } of sizes) {
        expect(width > height).toBe(orientation === 'Landscape')
      }
    })
  }
})
