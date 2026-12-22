import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, type Page, test } from '@playwright/test'

import { uploadFixture } from '../helpers/fileUpload'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const fixturePath = path.resolve(
  currentDir,
  '..',
  'fixtures',
  'sortents-draw-order.dxf'
)

async function waitForViewerReady(page: Page) {
  await expect(page.locator('.ml-cad-container')).toBeVisible({
    timeout: 30_000
  })
  await expect(page.locator('.ml-cad-container canvas').first()).toBeVisible()
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const v = (
            window as Window & {
              AcApDocManager?: {
                instance?: { curView?: { isConvertingEntities?: boolean } }
              }
            }
          ).AcApDocManager?.instance?.curView
          return !!v && v.isConvertingEntities !== true
        }),
      { timeout: 60_000 }
    )
    .toBe(true)
}

async function sampleWcsPixelRgb(
  page: Page,
  wcsPoints: Array<{ x: number; y: number }>
): Promise<Array<{ r: number; g: number; b: number }>> {
  const canvas = page.locator('.ml-cad-container canvas').first()
  const pngBase64 = (await canvas.screenshot()).toString('base64')
  return await page.evaluate(
    async ({ imageBase64, points }) => {
      const view = (
        window as unknown as {
          AcApDocManager: {
            instance: {
              curView: {
                canvas: HTMLCanvasElement
                worldToScreen: (pt: { x: number; y: number }) => {
                  x: number
                  y: number
                }
              }
            }
          }
        }
      ).AcApDocManager.instance.curView

      const image = new Image()
      image.src = `data:image/png;base64,${imageBase64}`
      await image.decode()

      const probe = document.createElement('canvas')
      probe.width = image.naturalWidth
      probe.height = image.naturalHeight
      const ctx = probe.getContext('2d')!
      ctx.drawImage(image, 0, 0)

      const scaleX = image.naturalWidth / view.canvas.clientWidth
      const scaleY = image.naturalHeight / view.canvas.clientHeight

      return points.map(pt => {
        const screen = view.worldToScreen(pt)
        const px = Math.min(
          probe.width - 1,
          Math.max(0, Math.round(screen.x * scaleX))
        )
        const py = Math.min(
          probe.height - 1,
          Math.max(0, Math.round(screen.y * scaleY))
        )
        const [r, g, b] = ctx.getImageData(px, py, 1, 1).data
        return { r, g, b }
      })
    },
    { imageBase64: pngBase64, points: wcsPoints }
  )
}

test('renders hatches and linework in SORTENTSTABLE draw order across 2D and tilted 3D views', async ({
  page
}) => {
  await expect(async () => {
    await page.goto('/')
    await uploadFixture(page, fixturePath)
    await expect(page.locator('.ml-cad-container')).toBeVisible({
      timeout: 15_000
    })
  }).toPass({ timeout: 60_000 })

  await waitForViewerReady(page)
  await expect(page.locator('.ml-ccl-overlay:visible')).toHaveCount(0)

  // Panel 1 (20, 20): red hatch sent below green hatch via SORTENTSTABLE -> green wins.
  // Panel 2 (80, 20): blue hatch appended after yellow wide polyline -> blue wins (no -50 tier).
  // Panel 3 (140, 20): blue hatch sent below yellow wide polyline via SORTENTSTABLE -> yellow wins.
  const checkThreePanels = async () => {
    const [panel1, panel2, panel3] = await sampleWcsPixelRgb(page, [
      { x: 20, y: 20 },
      { x: 80, y: 20 },
      { x: 140, y: 20 }
    ])
    expect(panel1.g).toBeGreaterThan(180)
    expect(panel1.r).toBeLessThan(80)

    expect(panel2.b).toBeGreaterThan(180)
    expect(panel2.r).toBeLessThan(80)
    expect(panel2.g).toBeLessThan(80)

    expect(panel3.r).toBeGreaterThan(180)
    expect(panel3.g).toBeGreaterThan(180)
    expect(panel3.b).toBeLessThan(80)
  }

  await checkThreePanels()

  // Tilt to SW isometric so coplanar occlusion is checked off the XY plane.
  const orbitButton = page.locator('.ml-orbit-mode-button')
  await expect(orbitButton).toBeVisible()
  await orbitButton.click()
  await expect(orbitButton).toHaveAttribute('aria-pressed', 'true')

  await page.evaluate(() => {
    const view = (
      window as unknown as {
        AcApDocManager: {
          instance: {
            curView: {
              setFreeOrbitEnabled: (enabled: boolean) => void
              activeLayoutView: {
                setViewOrientation: (orientation: {
                  directionFromTarget: { x: number; y: number; z: number }
                  up: { x: number; y: number; z: number }
                }) => void
              }
              zoomToFitDrawing?: () => void
            }
          }
        }
      }
    ).AcApDocManager.instance.curView
    view.setFreeOrbitEnabled(true)
    view.activeLayoutView.setViewOrientation({
      directionFromTarget: { x: -1, y: -1, z: 1 },
      up: { x: 0, y: 0, z: 1 }
    })
    view.zoomToFitDrawing?.()
  })

  await expect
    .poll(() =>
      page.evaluate(() => {
        const view = (
          window as unknown as {
            AcApDocManager: {
              instance: { curView: { isPlanView: () => boolean } }
            }
          }
        ).AcApDocManager.instance.curView
        return view.isPlanView()
      })
    )
    .toBe(false)

  await checkThreePanels()
})
