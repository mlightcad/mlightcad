import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, type Page, test } from '@playwright/test'

import { uploadFixture } from '../helpers/fileUpload'

/**
 * Model space holds one INSERT of `OUTER_BLK`. `INNER_BLK` sorts first, so it
 * is what the Edit Block Definition dialog picks without a selection.
 */
const fixture = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'fixtures',
  'nested-insert-layers.dxf'
)

let viewerModuleUrl: string | undefined

test.beforeEach(async ({ page }) => {
  viewerModuleUrl = undefined
  // Import the same viewer module instance the app uses to read its state.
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
  await uploadFixture(page, fixture, { accessMode: 'Write' })
  await expect(page.locator('.ml-cad-container')).toBeVisible({
    timeout: 30_000
  })
  await expect.poll(() => viewerModuleUrl).toBeTruthy()
  await expect.poll(() => selectInsert(page), { timeout: 30_000 }).toBe(1)
})

/** Preselects the model-space INSERT and returns the selection size. */
async function selectInsert(page: Page): Promise<number> {
  return page.evaluate(async url => {
    const mod = await import(/* @vite-ignore */ url)
    const mgr = mod.AcApDocManager.instance
    const ids: string[] = []
    for (const entity of mgr.curDocument.database.tables.blockTable.modelSpace.newIterator()) {
      if (entity.dxfTypeName === 'INSERT') ids.push(entity.objectId)
    }
    mgr.curView.selectionSet.clear()
    mgr.curView.selectionSet.add(ids)
    return mgr.curView.selectionSet.count
  }, viewerModuleUrl!)
}

/** Name of the block open in the Block Editor, if any. */
async function editedBlock(page: Page): Promise<string | undefined> {
  return page.evaluate(async url => {
    const mod = await import(/* @vite-ignore */ url)
    return mod.acapBlockEditSession.session?.blockName
  }, viewerModuleUrl!)
}

async function enterInput(page: Page, value: string) {
  const commandInput = page.locator('input.ml-cli-text')
  await commandInput.fill(value)
  await commandInput.press('Enter')
}

test('BEDIT highlights the preselected block in its dialog', async ({
  page
}) => {
  await enterInput(page, 'bedit')
  await expect(page.locator('.ml-edit-block-dlg__item.is-active')).toHaveText(
    'OUTER_BLK'
  )
  expect(await editedBlock(page)).toBeUndefined()
})

test('-BEDIT opens the preselected block without prompting', async ({
  page
}) => {
  await enterInput(page, '-bedit')
  await expect.poll(() => editedBlock(page)).toBe('OUTER_BLK')
  await expect(page.locator('.ml-edit-block-dlg')).toBeHidden()
})
