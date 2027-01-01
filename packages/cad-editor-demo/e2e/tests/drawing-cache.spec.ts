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

interface CacheE2EContext {
  key: string
  sourceSha256: string
  parserId: string
  parserVersion: string
  namespaceKey: string
  formatVersion: number
  optionsKey: string
}

interface CacheE2EEntry {
  context: CacheE2EContext
  displayName?: string
  sourceBytes?: number
}

interface CacheE2EProvider {
  _currentContext?: Omit<CacheE2EContext, 'key' | 'sourceSha256'>
  resolve(request: {
    context: CacheE2EContext
    displayName?: string
    applicationVersion?: string
    getSource: () => ArrayBuffer
    create: () => Promise<unknown>
  }): Promise<unknown>
  get(context: CacheE2EContext): Promise<unknown | undefined>
  listEntries?: () => Promise<CacheE2EEntry[]>
}

interface CacheE2EComponent {
  setupState?: {
    parsedModelCacheProvider?: CacheE2EProvider
  }
}

type CacheE2ERoot = HTMLElement & {
  __vueParentComponent?: CacheE2EComponent
}

async function gotoLanding(page: Page) {
  const uploadScreen = page.locator('.upload-screen')
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.goto('/')
    try {
      await expect(uploadScreen).toBeVisible({ timeout: 20_000 })
      return
    } catch (error) {
      if (attempt === 2) throw error
    }
  }
}

async function enableParsedModelCache(page: Page) {
  await page.getByTestId('landing-nav-options').click()
  await page.getByRole('switch', { name: 'Local parsed-model cache' }).click()
  await page.getByTestId('landing-nav-home').click()
}

async function seedCurrentCacheEntry(
  page: Page,
  displayName: string,
  applicationVersion: string
) {
  await page.evaluate(
    async ({ displayName, applicationVersion }) => {
      const app = (document.querySelector('#app-root') as CacheE2ERoot | null)
        ?.__vueParentComponent
      const provider = app?.setupState?.parsedModelCacheProvider
      const identity = provider?._currentContext
      if (!provider || !identity || !provider.listEntries) {
        throw new Error('The opted-in local parsed-model cache is unavailable.')
      }

      const context = {
        ...identity,
        key: `drawing-cache-e2e-${displayName}`,
        sourceSha256: 'b'.repeat(64)
      }
      await provider.resolve({
        context,
        displayName,
        applicationVersion,
        getSource: () => new ArrayBuffer(0),
        create: async () => ({ e2e: true })
      })
      await provider.listEntries()
    },
    { displayName, applicationVersion }
  )
}

test('users can remove parsed-model cache entries from the File menu', async ({
  page
}) => {
  test.setTimeout(180_000)
  await gotoLanding(page)
  await expect(page.locator('.cached-card')).toHaveCount(0)
  await enableParsedModelCache(page)
  await expect(page.locator('.cached-card')).toBeVisible({ timeout: 60_000 })
  const { version: appVersion } = JSON.parse(
    await readFile(path.resolve(currentDir, '..', '..', 'package.json'), 'utf8')
  ) as { version: string }

  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('mlightcad-parsed-model-cache-v1', 2)
      request.onsuccess = () => {
        const database = request.result
        const context = {
          key: 'stale-cache-ui-e2e-entry',
          sourceSha256: 'a'.repeat(64),
          parserId: 'old-parser',
          parserVersion: 'old',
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
          createdAt: Date.now(),
          lastAccessedAt: Date.now(),
          payloadBytes: 3
        })
        transaction.objectStore('payloads').put({
          key: context.key,
          payload: { stale: true }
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

  const staleEntryState = await page.evaluate(async () => {
    const app = (document.querySelector('#app-root') as CacheE2ERoot | null)
      ?.__vueParentComponent
    const provider = app?.setupState?.parsedModelCacheProvider
    if (!provider?.listEntries) {
      throw new Error('The parsed-model cache provider is unavailable.')
    }
    const staleEntries = await provider.listEntries()
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('mlightcad-parsed-model-cache-v1', 2)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const staleRecord = await new Promise<unknown>((resolve, reject) => {
      const transaction = database.transaction('entries', 'readonly')
      const request = transaction
        .objectStore('entries')
        .get('stale-cache-ui-e2e-entry')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    database.close()
    return {
      listed: staleEntries.some(
        entry => entry.context.key === 'stale-cache-ui-e2e-entry'
      ),
      stillStored: staleRecord != null
    }
  })
  expect(staleEntryState).toEqual({
    listed: false,
    stillStored: false
  })
  await seedCurrentCacheEntry(page, 'Plan-A.dwg', appVersion)

  const cachedSection = page.locator('.cached-card')
  await cachedSection.getByRole('button', { name: 'Refresh' }).click()
  await expect(cachedSection.getByText('Plan-A.dwg')).toBeVisible()
  await expect(cachedSection.getByText(appVersion)).toBeVisible()

  await uploadFixture(page, drawingFixture)
  await expect(page.locator('.ml-ccl-overlay:visible')).toHaveCount(0, {
    timeout: 60_000
  })
  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: 'Drawing Cache' }).click()
  await expect(page.getByText('Plan-A.dwg')).toBeVisible()

  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).last().click()

  await expect(page.getByText('No cached drawings.')).toBeVisible()
})

test('evicts the least recently used parsed-model cache entry', async ({
  page
}) => {
  test.setTimeout(180_000)
  await gotoLanding(page)
  await enableParsedModelCache(page)

  const result = await page.evaluate(async () => {
    const app = (document.querySelector('#app-root') as CacheE2ERoot | null)
      ?.__vueParentComponent
    const provider = app?.setupState?.parsedModelCacheProvider
    const identity = provider?._currentContext
    if (!provider || !identity || !provider.listEntries) {
      throw new Error('The opted-in local parsed-model cache is unavailable.')
    }

    let sourceCopiesRequested = 0
    const contextAt = (index: number) => ({
      ...identity,
      key: `drawing-cache-lru-e2e-${index}`,
      sourceSha256: index.toString(16).padStart(64, '0')
    })
    for (let index = 0; index < 100; index++) {
      await provider.resolve({
        context: contextAt(index),
        create: async () => ({ index }),
        getSource: () => {
          sourceCopiesRequested++
          return new ArrayBuffer(0)
        }
      })
    }
    await provider.listEntries()
    await new Promise(resolve => setTimeout(resolve, 10))
    await provider.get(contextAt(0))

    await provider.resolve({
      context: contextAt(100),
      create: async () => ({ index: 100 }),
      getSource: () => {
        sourceCopiesRequested++
        return new ArrayBuffer(0)
      }
    })
    const entries = await provider.listEntries()
    return {
      keys: entries.map(entry => entry.context.key),
      sourceCopiesRequested
    }
  })

  expect(result.keys).toContain('drawing-cache-lru-e2e-0')
  expect(result.keys).toContain('drawing-cache-lru-e2e-100')
  expect(result.keys).not.toContain('drawing-cache-lru-e2e-1')
  expect(result.sourceCopiesRequested).toBe(0)
})

test('opens a cached parsed drawing from the landing page without reparsing', async ({
  page
}) => {
  test.setTimeout(180_000)
  const drawingBytes = await readFile(drawingFixture)
  const eofMarker = Buffer.from('0\nEOF\n')
  const eofOffset = drawingBytes.lastIndexOf(eofMarker)
  if (eofOffset < 0) throw new Error('The DXF fixture has no EOF marker.')
  const paddingRecord = '999\ncache-size-threshold\n'
  const paddingCount = Math.ceil(
    (1024 * 1024 - drawingBytes.byteLength) / Buffer.byteLength(paddingRecord)
  )
  const cacheableDrawingBytes = Buffer.concat([
    drawingBytes.subarray(0, eofOffset),
    Buffer.from(paddingRecord.repeat(paddingCount)),
    drawingBytes.subarray(eofOffset)
  ])
  const { version: appVersion } = JSON.parse(
    await readFile(path.resolve(currentDir, '..', '..', 'package.json'), 'utf8')
  ) as { version: string }
  await gotoLanding(page)
  await enableParsedModelCache(page)
  const fileInput = page
    .locator('.file-open-host input[type="file"], input[type="file"]')
    .first()
  await expect(fileInput).toBeAttached({ timeout: 45_000 })
  await fileInput.setInputFiles({
    name: 'cached-plan.dwg',
    mimeType: 'application/octet-stream',
    buffer: cacheableDrawingBytes
  })

  await expect(page.locator('.ml-cad-viewer-container')).toBeVisible()
  await expect(page.locator('.ml-ccl-overlay:visible')).toHaveCount(0, {
    timeout: 60_000
  })
  const persistedEntries = await page.evaluate(async () => {
    const app = (document.querySelector('#app-root') as CacheE2ERoot | null)
      ?.__vueParentComponent
    const provider = app?.setupState?.parsedModelCacheProvider
    if (!provider?.listEntries) {
      throw new Error('The parsed-model cache provider cannot list entries.')
    }
    return provider.listEntries()
  })
  const persistedEntry = persistedEntries.find(
    entry => entry.displayName === 'cached-plan.dwg'
  )
  expect(persistedEntry).toBeDefined()
  expect(persistedEntry?.sourceBytes).toBe(cacheableDrawingBytes.byteLength)

  await page.reload()
  const cacheSection = page.locator('.cached-card')
  await expect(cacheSection).toBeVisible()
  await expect(cacheSection.getByText('cached-plan.dwg')).toBeVisible()
  const parserCell = cacheSection.locator('tbody tr td').nth(1)
  await expect(parserCell).toContainText('libredwg-converter@')
  await expect(parserCell).toContainText('libredwg-web@')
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
