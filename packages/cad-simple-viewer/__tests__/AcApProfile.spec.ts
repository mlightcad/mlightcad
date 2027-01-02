import {
  acapGetProfile,
  acapIsProfileCommandAllowed,
  acapMergeProfile,
  acapResolveProfile
} from '../src/app/AcApProfile'
import { acapResolveDocManagerOptions } from '../src/app/acapResolveDocManagerOptions'
import { AcEdOpenMode } from '../src/editor/view/AcEdOpenMode'

describe('AcApProfile', () => {
  it('returns cloned built-in profiles', () => {
    const viewer = acapGetProfile('viewer')
    viewer.settings!.isShowCommandLine = true
    expect(acapGetProfile('viewer').settings?.isShowCommandLine).toBe(false)
  })

  it('presets viewer open mode, black backgrounds, and hidden command line', () => {
    const viewer = acapGetProfile('viewer')
    expect(viewer.open?.mode).toBe(AcEdOpenMode.Read)
    expect(viewer.open?.progressiveRendering).toBe(true)
    expect(viewer.background).toEqual({
      model: 0x000000,
      paper: 0x000000,
      paperExterior: 0x000000,
      alpha: 1
    })
    expect(viewer.settings?.isShowCommandLine).toBe(false)
    expect(viewer.settings?.displayPaperBackground).toBe(false)
    expect(viewer.commands).toBe('viewer')
    const viewerUi = viewer.docManager?.simpleUi
    expect(viewerUi).toEqual(
      expect.objectContaining({
        toolbar: { items: expect.any(Array) },
        layouts: {
          phone: { toolbar: { items: expect.any(Array) } }
        }
      })
    )
    if (typeof viewerUi === 'object') {
      expect(viewerUi.layouts?.phone?.toolbar?.items).toEqual(
        viewerUi.toolbar?.items
      )
    }
  })

  it('presets gis transparent light backgrounds', () => {
    const gis = acapGetProfile('gis')
    expect(gis.background).toEqual({
      model: 0xffffff,
      paper: 0xffffff,
      paperExterior: 0xffffff,
      alpha: 0
    })
    expect(gis.settings?.displayPaperBackground).toBe(false)
    expect(gis.settings?.isShowCommandLine).toBe(false)
    expect(gis.settings?.isShowEntityInfo).toBe(true)
  })

  it('lets host overrides win when merging profiles', () => {
    const merged = acapMergeProfile(acapGetProfile('gis'), {
      settings: { isShowCommandLine: true },
      background: { alpha: 1 }
    })
    expect(merged.settings?.isShowCommandLine).toBe(true)
    expect(merged.settings?.isShowEntityInfo).toBe(true)
    expect(merged.background?.alpha).toBe(1)
    expect(merged.background?.model).toBe(0xffffff)
  })

  it('allows viewer commands for measure and blocks draw / new', () => {
    expect(acapIsProfileCommandAllowed('viewer', 'ZOOM')).toBe(true)
    expect(acapIsProfileCommandAllowed('viewer', 'MEASUREDISTANCE')).toBe(true)
    expect(acapIsProfileCommandAllowed('gis', 'OPEN')).toBe(true)
    expect(acapIsProfileCommandAllowed('viewer', 'LINE')).toBe(false)
    expect(acapIsProfileCommandAllowed('gis', 'QNEW')).toBe(false)
    expect(acapIsProfileCommandAllowed('editor', 'LINE')).toBe(true)
    expect(acapIsProfileCommandAllowed('all', 'LINE')).toBe(true)
  })

  it('throws on an unknown profile name', () => {
    expect(() => acapResolveProfile('plot' as 'viewer')).toThrow(
      /Unknown CAD profile/
    )
  })
})

describe('acapResolveDocManagerOptions', () => {
  it('leaves host options unchanged when profile is omitted', () => {
    const host = { autoResize: true, simpleUi: false as const }
    const resolved = acapResolveDocManagerOptions(host)
    expect(resolved.options).toBe(host)
    expect(resolved.commandSet).toBe('all')
    expect(resolved.profile).toBeUndefined()
  })

  it('lets host fields override the viewer profile', () => {
    const resolved = acapResolveDocManagerOptions({
      profile: 'viewer',
      disableExport: true,
      simpleUi: { toolbar: { placement: 'left' } },
      settings: { isShowCommandLine: true }
    })
    expect(resolved.commandSet).toBe('viewer')
    expect(resolved.options.disableExport).toBe(true)
    expect(resolved.options.simpleUi).toEqual({
      toolbar: {
        items: expect.any(Array),
        placement: 'left'
      },
      layouts: {
        phone: {
          toolbar: {
            items: expect.any(Array)
          }
        }
      }
    })
    expect(resolved.hostSettings?.isShowCommandLine).toBe(true)
    expect(resolved.profileSettings?.isShowCommandLine).toBe(false)
    expect(resolved.open?.mode).toBe(AcEdOpenMode.Read)
    expect(resolved.open?.sysVars?.modelbkcolor).toBeDefined()
  })

  it('lets simpleUi: false replace profile chrome', () => {
    const resolved = acapResolveDocManagerOptions({
      profile: 'viewer',
      simpleUi: false
    })
    expect(resolved.options.simpleUi).toBe(false)
  })
})
