jest.mock('@mlightcad/cad-simple-viewer', () => {
  const { acapResolveProfile } = jest.requireActual(
    '../../cad-simple-viewer/src/app/AcApProfile.ts'
  )
  const { AcEdOpenMode } = jest.requireActual(
    '../../cad-simple-viewer/src/editor/view/AcEdOpenMode.ts'
  )
  return {
    AcEdOpenMode,
    acapResolveProfile
  }
})

import { AcEdOpenMode } from '@mlightcad/cad-simple-viewer'

import { resolveMlCadViewerProfile } from '../src/component/resolveMlCadViewerProfile'

describe('resolveMlCadViewerProfile', () => {
  it('keeps historical cad-editor defaults when profile is omitted', () => {
    expect(resolveMlCadViewerProfile({})).toEqual({
      profile: undefined,
      mode: AcEdOpenMode.Write,
      disableExport: false,
      useMainThreadDraw: true,
      drawNoPlotLayers: true,
      progressiveRendering: false,
      textLoading: 'background',
      circleSides: 50,
      paperSpaceBackground: 0xffffff,
      openViewMode: undefined
    })
  })

  it('uses viewer profile defaults and lets explicit props win', () => {
    const resolved = resolveMlCadViewerProfile({ profile: 'viewer' })
    expect(resolved.mode).toBe(AcEdOpenMode.Read)
    expect(resolved.progressiveRendering).toBe(true)
    expect(resolved.paperSpaceBackground).toBe(0x000000)

    const overridden = resolveMlCadViewerProfile({
      profile: 'viewer',
      mode: AcEdOpenMode.Write
    })
    expect(overridden.mode).toBe(AcEdOpenMode.Write)
  })

  it('uses a transparent-ready light paper colour for gis', () => {
    const resolved = resolveMlCadViewerProfile({ profile: 'gis' })
    expect(resolved.mode).toBe(AcEdOpenMode.Read)
    expect(resolved.paperSpaceBackground).toBe(0xffffff)
    expect(resolved.profile?.background?.alpha).toBe(0)
  })
})
