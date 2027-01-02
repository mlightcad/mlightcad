jest.mock('@mlightcad/cad-simple-viewer', () => ({
  AcTrView2d: class AcTrView2d {}
}))

import { AcTrView2d } from '@mlightcad/cad-simple-viewer'

import {
  AcApHtmlConvertor,
  withAcApHtmlExportDisplayRestored,
  withAcApHtmlExportLineWeight
} from '../src/AcApHtmlConvertor'
import { resolveAcApHtmlExportOptions } from '../src/AcApHtmlExportOptions'

describe('AcApHtmlConvertor', () => {
  const convertor = new AcApHtmlConvertor()

  it('normalizes the configured host origin in resolved export options', () => {
    expect(
      resolveAcApHtmlExportOptions({
        hostBridge: { parentOrigin: 'https://host.example/' }
      }).hostBridge
    ).toEqual({ parentOrigin: 'https://host.example' })
  })

  it('resolves 3D navigation independently of the host bridge', () => {
    expect(
      resolveAcApHtmlExportOptions({
        hostBridge: { parentOrigin: 'https://host.example/' }
      })
    ).toMatchObject({
      enable3DNavigation: false,
      hostBridge: { parentOrigin: 'https://host.example' }
    })
    expect(
      resolveAcApHtmlExportOptions({
        enable3DNavigation: true,
        hostBridge: { parentOrigin: 'https://host.example/' }
      })
    ).toMatchObject({
      enable3DNavigation: true,
      hostBridge: { parentOrigin: 'https://host.example' }
    })
  })

  it('defaults lineweight export to follow the drawing LWDISPLAY flag', () => {
    expect(resolveAcApHtmlExportOptions().lineWeight).toBe('follow')
    expect(
      resolveAcApHtmlExportOptions({ lineWeight: 'show' }).lineWeight
    ).toBe('show')
    expect(
      resolveAcApHtmlExportOptions({ lineWeight: 'hide' }).lineWeight
    ).toBe('hide')
    expect(
      resolveAcApHtmlExportOptions({
        lineWeight: 'plot' as never
      }).lineWeight
    ).toBe('follow')
  })

  it('rejects an invalid host bridge origin while resolving export options', () => {
    expect(() =>
      resolveAcApHtmlExportOptions({
        hostBridge: { parentOrigin: 'https://host.example/path' }
      })
    ).toThrow(/exact HTTP\(S\) parent origin/)
  })

  describe('prepareAcTrView2dForHtmlExport', () => {
    it('rejects views without a CAD scene', async () => {
      await expect(
        convertor.prepareAcTrView2dForHtmlExport({} as never)
      ).rejects.toThrow(
        'CAD scene is not available. Open a drawing before exporting to HTML.'
      )
    })

    it('rejects non-2D views', async () => {
      const view = {
        cadScene: {}
      }

      await expect(
        convertor.prepareAcTrView2dForHtmlExport(view as never)
      ).rejects.toThrow('HTML export requires a 2D CAD view.')
    })

    it('converts missing entities and yields before returning the view', async () => {
      const ensureEntitiesConvertedForExport = jest
        .fn()
        .mockResolvedValue(undefined)
      const view = Object.create(AcTrView2d.prototype) as AcTrView2d & {
        cadScene: object
        ensureEntitiesConvertedForExport: jest.Mock
      }
      Object.assign(view, {
        cadScene: {},
        ensureEntitiesConvertedForExport
      })

      const prepared = await convertor.prepareAcTrView2dForHtmlExport(view)

      expect(prepared).toBe(view)
      expect(ensureEntitiesConvertedForExport).toHaveBeenCalledTimes(1)
      expect(ensureEntitiesConvertedForExport).toHaveBeenCalledWith({
        includeInvisibleLayers: true,
        includeLayouts: true
      })
    })

    it('skips paper-space conversion when layouts are not exported', async () => {
      const ensureEntitiesConvertedForExport = jest
        .fn()
        .mockResolvedValue(undefined)
      const view = Object.create(AcTrView2d.prototype) as AcTrView2d & {
        cadScene: object
        ensureEntitiesConvertedForExport: jest.Mock
      }
      Object.assign(view, {
        cadScene: {},
        ensureEntitiesConvertedForExport
      })

      await convertor.prepareAcTrView2dForHtmlExport(view, {
        exportLayouts: false
      })

      expect(ensureEntitiesConvertedForExport).toHaveBeenCalledWith({
        includeInvisibleLayers: true,
        includeLayouts: false
      })
    })
  })

  describe('withAcApHtmlExportDisplayRestored', () => {
    function createReadingModeView(enabled: boolean) {
      const view = Object.create(AcTrView2d.prototype) as AcTrView2d & {
        readingModeEnabled: boolean
        setReadingMode: jest.Mock
        setShowLineWeight: jest.Mock
        clearForRegen: jest.Mock
      }
      Object.assign(view, {
        readingModeEnabled: enabled,
        setReadingMode: jest.fn((next: boolean) => {
          view.readingModeEnabled = next
        }),
        setShowLineWeight: jest.fn(() => false),
        clearForRegen: jest.fn()
      })
      return view
    }

    it('temporarily clears reading mode around the export callback', async () => {
      const view = createReadingModeView(true)

      let readingModeDuringExport = true
      const result = await withAcApHtmlExportDisplayRestored(view, async () => {
        readingModeDuringExport = view.readingModeEnabled
        return 'ok'
      })

      expect(result).toBe('ok')
      expect(readingModeDuringExport).toBe(false)
      expect(view.readingModeEnabled).toBe(true)
      expect(view.setReadingMode).toHaveBeenNthCalledWith(1, false)
      expect(view.setReadingMode).toHaveBeenNthCalledWith(2, true)
      expect(view.setReadingMode).toHaveBeenCalledTimes(2)
    })

    it('does not touch reading mode when it is already off', async () => {
      const view = createReadingModeView(false)

      await withAcApHtmlExportDisplayRestored(view, async () => 'ok')

      expect(view.setReadingMode).not.toHaveBeenCalled()
    })

    it('restores reading mode when the export callback throws', async () => {
      const view = createReadingModeView(true)

      await expect(
        withAcApHtmlExportDisplayRestored(view, async () => {
          throw new Error('snapshot failed')
        })
      ).rejects.toThrow('snapshot failed')

      expect(view.readingModeEnabled).toBe(true)
      expect(view.setReadingMode).toHaveBeenNthCalledWith(1, false)
      expect(view.setReadingMode).toHaveBeenNthCalledWith(2, true)
    })

    it('does not rebuild line geometry or regenerate the live scene', async () => {
      const view = createReadingModeView(false)

      await withAcApHtmlExportDisplayRestored(view, async () => 'ok')

      expect(view.setShowLineWeight).not.toHaveBeenCalled()
      expect(view.clearForRegen).not.toHaveBeenCalled()
    })
  })

  describe('withAcApHtmlExportLineWeight', () => {
    function createLineWeightView(showLineWeight: boolean) {
      const view = Object.create(AcTrView2d.prototype) as AcTrView2d & {
        renderer: { showLineWeight: boolean }
        setShowLineWeight: jest.Mock
        clearForRegen: jest.Mock
        markLineWeightGeometryReady: jest.Mock
        ensureEntitiesConvertedForExport: jest.Mock
        syncLineWeightsForExport: jest.Mock
      }
      Object.assign(view, {
        renderer: { showLineWeight },
        setShowLineWeight: jest.fn((next: boolean) => {
          const needsUpgrade = next && !view.renderer.showLineWeight
          view.renderer.showLineWeight = next
          return needsUpgrade
        }),
        clearForRegen: jest.fn(),
        markLineWeightGeometryReady: jest.fn(),
        ensureEntitiesConvertedForExport: jest
          .fn()
          .mockResolvedValue(undefined),
        syncLineWeightsForExport: jest.fn()
      })
      return view
    }

    it('leaves the live scene alone when display already matches', async () => {
      const view = createLineWeightView(false)
      const database = { regen: jest.fn() }

      await withAcApHtmlExportLineWeight(
        view,
        database as never,
        false,
        {},
        async () => 'ok'
      )

      expect(view.setShowLineWeight).not.toHaveBeenCalled()
      expect(database.regen).not.toHaveBeenCalled()
    })

    it('upgrades GL_LINES geometry when export shows lineweights', async () => {
      const view = createLineWeightView(false)
      const database = { regen: jest.fn() }
      let showDuringExport = false

      await withAcApHtmlExportLineWeight(
        view,
        database as never,
        true,
        { exportInvisibleLayers: true, exportLayouts: false },
        async () => {
          showDuringExport = view.renderer.showLineWeight
          return 'ok'
        }
      )

      expect(showDuringExport).toBe(true)
      expect(view.clearForRegen).toHaveBeenCalledTimes(1)
      expect(database.regen).toHaveBeenCalledTimes(1)
      expect(view.markLineWeightGeometryReady).toHaveBeenCalledTimes(1)
      expect(view.ensureEntitiesConvertedForExport).toHaveBeenCalledWith({
        includeInvisibleLayers: true,
        includeLayouts: false
      })
      expect(view.syncLineWeightsForExport).toHaveBeenCalledTimes(1)
      expect(view.renderer.showLineWeight).toBe(false)
    })

    it('hides fat strokes for export and restores the live display', async () => {
      const view = createLineWeightView(true)
      const database = { regen: jest.fn() }
      let showDuringExport = true

      await withAcApHtmlExportLineWeight(
        view,
        database as never,
        false,
        {},
        async () => {
          showDuringExport = view.renderer.showLineWeight
          return 'ok'
        }
      )

      expect(showDuringExport).toBe(false)
      expect(database.regen).not.toHaveBeenCalled()
      expect(view.renderer.showLineWeight).toBe(true)
    })

    it('restores the live display when the export callback throws', async () => {
      const view = createLineWeightView(true)
      const database = { regen: jest.fn() }

      await expect(
        withAcApHtmlExportLineWeight(
          view,
          database as never,
          false,
          {},
          async () => {
            throw new Error('snapshot failed')
          }
        )
      ).rejects.toThrow('snapshot failed')

      expect(view.renderer.showLineWeight).toBe(true)
    })
  })
})
