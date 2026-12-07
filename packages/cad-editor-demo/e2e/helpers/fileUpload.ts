import { expect, type Page } from '@playwright/test'

/** Open options live on their own landing page, not beside the file card. */
async function showOpenOptions(page: Page) {
  await page.getByRole('button', { name: 'Options', exact: true }).click()
}

/** File open / New Drawing controls live on the Home landing page. */
export async function showLandingHome(page: Page) {
  await page.getByRole('button', { name: 'Home', exact: true }).click()
}

export async function selectAccessMode(
  page: Page,
  mode: 'Read' | 'Review' | 'Write'
) {
  await showOpenOptions(page)
  await page.getByRole('radio', { name: new RegExp(`^${mode}\\b`) }).click()
}

export async function selectInitialViewMode(
  page: Page,
  mode: 'Auto' | 'Extents' | 'Saved'
) {
  await showOpenOptions(page)
  await page.getByRole('radio', { name: new RegExp(`^${mode}\\b`) }).click()
}

/**
 * Uploads a fixture through the example app's open-options UI.
 *
 * Pixel-based e2e checks need {@link AcApOpenViewMode.Extents} so the full
 * drawing is framed; Write access mode alone defaults to Saved (VPORT) view.
 */
export async function uploadFixture(
  page: Page,
  filePath: string,
  options?: {
    accessMode?: 'Read' | 'Review' | 'Write'
    initialView?: 'Auto' | 'Extents' | 'Saved'
  }
) {
  // Prefer the landing drop-zone input; other hidden file inputs may exist.
  const fileInput = page
    .locator('.file-open-host input[type="file"], input[type="file"]')
    .first()
  await expect(fileInput).toBeAttached({ timeout: 30_000 })
  await selectAccessMode(page, options?.accessMode ?? 'Write')
  await selectInitialViewMode(page, options?.initialView ?? 'Extents')
  await expect(
    page.getByRole('radio', {
      name: new RegExp(`^${options?.initialView ?? 'Extents'}\\b`)
    })
  ).toBeChecked()
  // Options hide the Home page with v-show today; return Home so uploads keep
  // working if that becomes v-if and so the open UI matches a real user path.
  await showLandingHome(page)
  await fileInput.setInputFiles(filePath)
}
