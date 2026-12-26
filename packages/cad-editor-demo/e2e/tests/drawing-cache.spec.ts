import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, type Page, test } from '@playwright/test'

import { uploadFixture } from '../helpers/fileUpload'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const drawingFixture = path.resolve(
  currentDir,
  '..',
  'fixtures',
  'minimal-line.dxf'
)

async function gotoLanding(page: Page) {
  await page.goto('/')
  const uploadScreen = page.locator('.upload-screen')
  try {
    await expect(uploadScreen).toBeVisible({ timeout: 20_000 })
  } catch {
    // Vite can reload the page once when it finishes cold dependency optimization.
    await page.reload()
    await expect(uploadScreen).toBeVisible({ timeout: 60_000 })
  }
}

test('users can remove parsed-model cache entries from the File menu', async ({
  page
}) => {
  await gotoLanding(page)
  await expect(page.locator('.cached-card')).toBeVisible({ timeout: 60_000 })
  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('mlightcad-parsed-model-cache-v1', 1)
      request.onsuccess = () => {
        const database = request.result
        const context = {
          key: 'cache-ui-e2e-entry',
          sourceSha256: 'a'.repeat(64),
          parserId: 'cache-ui-e2e',
          parserVersion: '1',
          namespaceKey: '',
          formatVersion: 1,
          optionsKey: ''
        }
        const transaction = database.transaction(
          ['entries', 'payloads'],
          'readwrite'
        )
        transaction.objectStore('entries').put({
          key: context.key,
          context,
          displayName: 'Plan-A.dwg',
          applicationVersion: '1.8.8',
          createdAt: Date.now(),
          payloadBytes: 3
        })
        transaction.objectStore('payloads').put({
          key: context.key,
          payload: new Uint8Array([4, 5, 6])
        })
        transaction.oncomplete = () => {
          database.close()
          resolve()
        }
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error)
      }
      request.onerror = () => reject(request.error)
    })
  })

  const cachedSection = page.locator('.cached-card')
  await cachedSection.getByRole('button', { name: 'Refresh' }).click()
  await expect(cachedSection.getByText('Plan-A.dwg')).toBeVisible()
  await expect(cachedSection.getByText('1.8.8')).toBeVisible()

  await uploadFixture(page, drawingFixture)
  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: 'Drawing Cache' }).click()
  await expect(page.getByText('Plan-A.dwg')).toBeVisible()

  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).last().click()

  await expect(page.getByText('No cached drawings.')).toBeVisible()
})

test('opens a cached parsed drawing from the landing page without reparsing', async ({
  page
}) => {
  const drawingBytes = await readFile(drawingFixture)
  const { version: appVersion } = JSON.parse(
    await readFile(path.resolve(currentDir, '..', '..', 'package.json'), 'utf8')
  ) as { version: string }
  await gotoLanding(page)
  const fileInput = page
    .locator('.file-open-host input[type="file"], input[type="file"]')
    .first()
  await expect(fileInput).toBeAttached({ timeout: 45_000 })
  await fileInput.setInputFiles({
    name: 'cached-plan.dwg',
    mimeType: 'application/octet-stream',
    buffer: drawingBytes
  })

  await expect(page.locator('.ml-cad-viewer-container')).toBeVisible()
  await expect(page.locator('.ml-ccl-overlay:visible')).toHaveCount(0, {
    timeout: 60_000
  })

  await page.reload()
  const cacheSection = page.locator('.cached-card')
  await expect(cacheSection).toBeVisible()
  await expect(cacheSection.getByText('cached-plan.dwg')).toBeVisible()
  await expect(cacheSection.getByText('3.16.30')).toBeVisible()
  await expect(cacheSection.getByText(appVersion)).toBeVisible()

  let parserWorkerRequests = 0
  await page.route('**/libredwg-parser-worker.js', async route => {
    parserWorkerRequests++
    await route.abort()
  })
  await cacheSection.getByRole('button', { name: 'Open' }).click()

  await expect(page.locator('.ml-cad-viewer-container')).toBeVisible()
  await expect(page.locator('.ml-ccl-overlay:visible')).toHaveCount(0, {
    timeout: 60_000
  })
  expect(parserWorkerRequests).toBe(0)
})
