import { ACEXPDF_DEFAULT_EXPORT_OPTIONS } from '@mlightcad/cad-pdf-core'

import {
  flowResolveHtmlExportOptions,
  flowResolvePdfExportOptions,
  flowResolvePngScale
} from '../src/core/exportParams'
import { FLOW_TASKS } from '../src/core/tasks'

const MIB = 1024 * 1024

/** Every task parameter has a default that can be fed to the resolvers. */
function defaultsFor(taskId: string): Record<string, string> {
  const task = FLOW_TASKS.find(item => item.id === taskId)
  if (!task) throw new Error(`Unknown task ${taskId}`)
  return Object.fromEntries(
    task.params.map(param => [param.key, param.default])
  )
}

describe('flowResolvePdfExportOptions', () => {
  it('matches the cad-pdf-core defaults when no parameters are given', () => {
    expect(flowResolvePdfExportOptions({})).toEqual({
      modelSpaceFit: 'smart',
      exportLayouts: true,
      exportEmptyLayouts: false,
      textMode: 'text',
      colorMode: 'color',
      paperSpaceArea: 'layout',
      orientation: 'default',
      drawNoPlotLayers: false
    })
  })

  it('keeps the to-pdf composer defaults in sync with the core defaults', () => {
    expect(flowResolvePdfExportOptions(defaultsFor('to-pdf'))).toEqual(
      ACEXPDF_DEFAULT_EXPORT_OPTIONS
    )
  })

  it('applies every selected PDF option', () => {
    expect(
      flowResolvePdfExportOptions({
        modelSpaceFit: 'extents',
        exportLayouts: 'false',
        exportEmptyLayouts: 'true',
        textMode: 'vector',
        colorMode: 'monochrome',
        drawNoPlotLayers: 'true'
      })
    ).toEqual({
      modelSpaceFit: 'extents',
      exportLayouts: false,
      exportEmptyLayouts: true,
      textMode: 'vector',
      colorMode: 'monochrome',
      paperSpaceArea: 'layout',
      orientation: 'default',
      drawNoPlotLayers: true
    })
  })

  it('falls back for unknown values and never offers display framing', () => {
    const options = flowResolvePdfExportOptions({
      modelSpaceFit: 'display',
      exportLayouts: 'maybe',
      textMode: 'raster',
      colorMode: 'sepia'
    })
    expect(options.modelSpaceFit).toBe('smart')
    expect(options.exportLayouts).toBe(true)
    expect(options.exportEmptyLayouts).toBe(false)
    expect(options.textMode).toBe('text')
    expect(options.colorMode).toBe('color')
    expect(options.drawNoPlotLayers).toBe(false)
  })
})

describe('flowResolveHtmlExportOptions', () => {
  it('resolves the to-html composer defaults without a password', () => {
    const options = flowResolveHtmlExportOptions(defaultsFor('to-html'))
    expect(options).toEqual({
      exportFormat: 'single',
      exportInvisibleLayers: true,
      exportLayouts: true,
      exportEmptyLayouts: false,
      background: 'black',
      initialView: 'fit',
      viewerMode: 'measure',
      enable3DNavigation: false,
      expiryDays: 'never',
      maxChunkBytes: 10 * MIB,
      compressChunks: true
    })
  })

  it('applies single-file security options', () => {
    const options = flowResolveHtmlExportOptions({
      ...defaultsFor('to-html'),
      expiryDays: '7',
      password: '  s3cret  '
    })
    expect(options.expiryDays).toBe(7)
    expect(options.password).toBe('s3cret')
  })

  it('applies and clamps multi-file package options', () => {
    const options = flowResolveHtmlExportOptions({
      ...defaultsFor('to-html'),
      exportFormat: 'multi',
      maxChunkMiB: '64',
      compressChunks: 'false'
    })
    expect(options.exportFormat).toBe('multi')
    expect(options.maxChunkBytes).toBe(64 * MIB)
    expect(options.compressChunks).toBe(false)

    expect(
      flowResolveHtmlExportOptions({ maxChunkMiB: '999' }).maxChunkBytes
    ).toBe(64 * MIB)
    expect(
      flowResolveHtmlExportOptions({ maxChunkMiB: '0' }).maxChunkBytes
    ).toBe(MIB)
    expect(
      flowResolveHtmlExportOptions({ maxChunkMiB: 'abc' }).maxChunkBytes
    ).toBe(10 * MIB)
  })

  it('applies display and capability options', () => {
    expect(
      flowResolveHtmlExportOptions({
        background: 'space',
        exportInvisibleLayers: 'false',
        exportLayouts: 'false',
        exportEmptyLayouts: 'true',
        initialView: 'current',
        viewerMode: 'view',
        enable3DNavigation: 'true'
      })
    ).toMatchObject({
      background: 'space',
      exportInvisibleLayers: false,
      exportLayouts: false,
      exportEmptyLayouts: true,
      initialView: 'current',
      viewerMode: 'view',
      enable3DNavigation: true
    })
  })

  it('falls back for unknown values and drops a blank password', () => {
    const options = flowResolveHtmlExportOptions({
      exportFormat: 'zip',
      background: 'grey',
      initialView: 'top',
      viewerMode: 'edit',
      expiryDays: 'custom',
      password: '   '
    })
    expect(options.exportFormat).toBe('single')
    expect(options.background).toBe('black')
    expect(options.initialView).toBe('fit')
    expect(options.viewerMode).toBe('measure')
    expect(options.expiryDays).toBe('never')
    expect(options.password).toBeUndefined()
  })
})

describe('flowResolvePngScale', () => {
  it('defaults to 1x and selects 2x', () => {
    expect(flowResolvePngScale({})).toBe(1)
    expect(flowResolvePngScale(defaultsFor('to-png'))).toBe(1)
    expect(flowResolvePngScale({ resolution: '2' })).toBe(2)
  })

  it('falls back for unknown values', () => {
    expect(flowResolvePngScale({ resolution: '4' })).toBe(1)
    expect(flowResolvePngScale({ resolution: 'abc' })).toBe(1)
  })

  it('keeps the to-png composer options in sync with the resolver', () => {
    const png = FLOW_TASKS.find(item => item.id === 'to-png')!
    const resolution = png.params.find(param => param.key === 'resolution')!
    for (const option of resolution.options ?? []) {
      expect(flowResolvePngScale({ resolution: option.value })).toBe(
        Number(option.value)
      )
    }
  })
})

describe('task parameter definitions', () => {
  it('only exposes PDF options that the headless export can honour', () => {
    const pdf = FLOW_TASKS.find(item => item.id === 'to-pdf')!
    const fit = pdf.params.find(param => param.key === 'modelSpaceFit')!
    expect(fit.options?.map(option => option.value)).toEqual([
      'smart',
      'extents'
    ])
  })

  it('gates packaging-specific HTML parameters on exportFormat', () => {
    const html = FLOW_TASKS.find(item => item.id === 'to-html')!
    const gated = html.params.filter(param => param.showWhen)
    expect(gated.map(param => param.key)).toEqual([
      'expiryDays',
      'password',
      'maxChunkMiB',
      'compressChunks'
    ])
    expect(
      gated
        .filter(param => param.key === 'expiryDays' || param.key === 'password')
        .every(param => param.showWhen?.values.includes('single'))
    ).toBe(true)
    expect(
      gated
        .filter(
          param => param.key === 'maxChunkMiB' || param.key === 'compressChunks'
        )
        .every(param => param.showWhen?.values.includes('multi'))
    ).toBe(true)
  })
})
