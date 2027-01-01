import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'

jest.mock('@mlightcad/cad-simple-viewer', () => ({
  ACAP_MESH_VISUAL_STYLE_PRESETS: {
    '2dWireframe': {},
    Wireframe: {},
    Gouraud: {},
    Realistic: {},
    Conceptual: {},
    Shaded: {},
    ShadedWithEdges: {},
    ShadesOfGray: {}
  }
}))

import { ACAP_MESH_VISUAL_STYLE_PRESETS } from '@mlightcad/cad-simple-viewer'

import {
  buildVisualStyleGalleryCategories,
  parseVisualStyleGalleryItemId,
  VISUAL_STYLE_GALLERY_ORDER,
  visualStyleGalleryItemId
} from '../src/component/ribbon/visualStyleGallery'

const SVG_DIR = join(__dirname, '../src/svg/visualStyle')

describe('visualStyleGallery', () => {
  it('lists every mesh visual-style preset once, in SHADEMODE gallery order', () => {
    expect(new Set(VISUAL_STYLE_GALLERY_ORDER)).toEqual(
      new Set(Object.keys(ACAP_MESH_VISUAL_STYLE_PRESETS))
    )
    expect(VISUAL_STYLE_GALLERY_ORDER).toEqual([
      '2dWireframe',
      'Wireframe',
      'Conceptual',
      'Realistic',
      'Shaded',
      'ShadedWithEdges',
      'ShadesOfGray',
      'Gouraud'
    ])
  })

  it('round-trips gallery item ids', () => {
    for (const kind of VISUAL_STYLE_GALLERY_ORDER) {
      const id = visualStyleGalleryItemId(kind)
      expect(id).toBe(`visual-style:${kind}`)
      expect(parseVisualStyleGalleryItemId(id)).toBe(kind)
    }
  })

  it('rejects unknown gallery item ids', () => {
    expect(parseVisualStyleGalleryItemId('cmd-line')).toBeUndefined()
    expect(parseVisualStyleGalleryItemId('visual-style:')).toBeUndefined()
    expect(parseVisualStyleGalleryItemId('visual-style:Hidden')).toBeUndefined()
  })

  it('builds one category with AutoCAD-style preview ids', () => {
    const categories = buildVisualStyleGalleryCategories(
      'Visual Styles',
      kind => kind,
      kind => `preview:${kind}`
    )
    expect(categories).toHaveLength(1)
    expect(categories[0].id).toBe('visual-styles')
    expect(categories[0].items.map(item => item.id)).toEqual(
      VISUAL_STYLE_GALLERY_ORDER.map(visualStyleGalleryItemId)
    )
    expect(categories[0].items[0].previewSvg).toBe('preview:2dWireframe')
  })
})

describe('visual style preview SVGs', () => {
  const svgByFile = Object.fromEntries(
    readdirSync(SVG_DIR)
      .filter(name => name.endsWith('.svg'))
      .map(name => [name, readFileSync(join(SVG_DIR, name), 'utf8')])
  )

  it('keeps one thumbnail file per mesh visual-style kind', () => {
    expect(Object.keys(svgByFile).sort()).toEqual(
      [
        'visualStyle2dWireframe.svg',
        'visualStyleConceptual.svg',
        'visualStyleGouraud.svg',
        'visualStyleRealistic.svg',
        'visualStyleShaded.svg',
        'visualStyleShadedWithEdges.svg',
        'visualStyleShadesOfGray.svg',
        'visualStyleWireframe3d.svg'
      ].sort()
    )
  })

  it('matches AutoCAD 2D Wireframe (white circle and rectangle on black)', () => {
    const svg = svgByFile['visualStyle2dWireframe.svg']
    expect(svg).toContain('fill="#000000"')
    expect(svg).toContain('<circle')
    expect(svg).toContain('<rect')
    expect(svg).toContain('stroke="#ffffff"')
  })

  it('matches AutoCAD 3D Wireframe (blue cone meridians, brown cube)', () => {
    const svg = svgByFile['visualStyleWireframe3d.svg']
    expect(svg).toContain('<ellipse')
    expect(svg).toContain('#3a8fd0')
    expect(svg).toContain('#c56a32')
    expect(svg).not.toContain('<polygon')
  })

  it('puts the checkerboard material on the cone for Realistic', () => {
    const svg = svgByFile['visualStyleRealistic.svg']
    expect(svg).toContain('<pattern')
    expect(svg).toContain('#e04030')
  })

  it('uses a blue cone and red cube for Shaded, with cube edges for Shaded with Edges', () => {
    expect(svgByFile['visualStyleShaded.svg']).toContain('#3a9ac8')
    expect(svgByFile['visualStyleShaded.svg']).toContain('#e04838')
    expect(svgByFile['visualStyleShaded.svg']).not.toContain('stroke="#1a1a1a"')
    expect(svgByFile['visualStyleShadedWithEdges.svg']).toContain(
      'stroke="#1a1a1a"'
    )
    expect(svgByFile['visualStyleShadedWithEdges.svg']).toContain('#d83c30')
  })

  it('uses an orange cube for Conceptual and a light cube for Shades of Gray', () => {
    expect(svgByFile['visualStyleConceptual.svg']).toContain('#e07030')
    expect(svgByFile['visualStyleShadesOfGray.svg']).toContain('#f4f4f4')
    expect(svgByFile['visualStyleShadesOfGray.svg']).toContain('#9a9a9a')
  })
})
