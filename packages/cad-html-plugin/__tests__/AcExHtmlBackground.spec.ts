import type { AcExHtmlSnapshot } from '@mlightcad/cad-html-core'
import {
  ACEX_HTML_BACKGROUND_BLACK,
  ACEX_HTML_BACKGROUND_WHITE,
  acexHtmlBackgroundRgb,
  acexHtmlLayoutBackground,
  acexHtmlApplyBackground,
  acexHtmlRemapSnapshotForegroundForBackground,
  acexHtmlRemapVertexColorsBuffer,
  acexHtmlResolveBackground,
  acexHtmlShouldRemapBatchInk,
  acexHtmlStampViewerInkFlags
} from '@mlightcad/cad-html-core'
import * as THREE from 'three'

function snapshot(options?: {
  lineColor?: number
  meshColor?: number
  texture?: boolean
  gradient?: { startColor: number; endColor: number }
}): AcExHtmlSnapshot {
  return {
    meta: { background: 0x112233 },
    layouts: [
      {
        lineBatches: [{ color: options?.lineColor ?? 0x000000 }],
        meshBatches: [
          {
            color: options?.meshColor ?? 0xffffff,
            texture: options?.texture
              ? { mimeType: 'image/png', bytes: new Uint8Array() }
              : undefined,
            gradientFill: options?.gradient
              ? {
                  startColor: options.gradient.startColor,
                  endColor: options.gradient.endColor,
                  angle: 0,
                  shift: 0,
                  gradientType: 0
                }
              : undefined
          }
        ]
      }
    ]
  } as unknown as AcExHtmlSnapshot
}

describe('HTML export background', () => {
  it('resolves omitted and black to black, and white to white', () => {
    expect(acexHtmlBackgroundRgb(undefined)).toBe(ACEX_HTML_BACKGROUND_BLACK)
    expect(acexHtmlBackgroundRgb('black')).toBe(ACEX_HTML_BACKGROUND_BLACK)
    expect(acexHtmlBackgroundRgb('white')).toBe(ACEX_HTML_BACKGROUND_WHITE)
  })

  it('keeps paper-space ink when the export canvas stays light', () => {
    const exported = snapshot({ lineColor: 0x000000, meshColor: 0xffffff })
    acexHtmlRemapSnapshotForegroundForBackground(
      exported,
      ACEX_HTML_BACKGROUND_WHITE,
      ACEX_HTML_BACKGROUND_WHITE
    )
    expect(exported.meta.background).toBe(ACEX_HTML_BACKGROUND_WHITE)
    expect(exported.layouts[0]!.lineBatches[0]!.color).toBe(0x000000)
    expect(exported.layouts[0]!.meshBatches[0]!.color).toBe(0xffffff)
  })

  it('flips near-black and near-white ink when paper space is exported on black', () => {
    const exported = snapshot({
      lineColor: 0x101010,
      meshColor: 0xf0f0f0,
      gradient: { startColor: 0x000000, endColor: 0xff0000 }
    })
    acexHtmlRemapSnapshotForegroundForBackground(
      exported,
      ACEX_HTML_BACKGROUND_WHITE,
      ACEX_HTML_BACKGROUND_BLACK
    )
    expect(exported.meta.background).toBe(ACEX_HTML_BACKGROUND_BLACK)
    expect(exported.layouts[0]!.lineBatches[0]!.color).toBe(0xffffff)
    expect(exported.layouts[0]!.meshBatches[0]!.color).toBe(0x000000)
    expect(exported.layouts[0]!.meshBatches[0]!.gradientFill!.startColor).toBe(
      0xffffff
    )
    expect(exported.layouts[0]!.meshBatches[0]!.gradientFill!.endColor).toBe(
      0xff0000
    )
  })

  it('does not tint image textures when the canvas flips', () => {
    const exported = snapshot({
      lineColor: 0xff00ff,
      meshColor: 0xffffff,
      texture: true
    })
    acexHtmlRemapSnapshotForegroundForBackground(
      exported,
      ACEX_HTML_BACKGROUND_BLACK,
      ACEX_HTML_BACKGROUND_WHITE
    )
    expect(exported.layouts[0]!.lineBatches[0]!.color).toBe(0xff00ff)
    expect(exported.layouts[0]!.meshBatches[0]!.color).toBe(0xffffff)
  })

  it('keeps white tint and remaps grayscale vertex-colour ink on canvas flip', () => {
    // Vertex-colour batches multiply material.color × packed RGB. Flipping the
    // white tint to black would wipe every colour (colorwh.dwg on white bg).
    // Grayscale-only buffers are ACI-7 / foreground ink and still flip.
    const colors = new Float32Array([
      1, 1, 1, // near-white ink → black
      0, 0, 0 // near-black ink → white
    ])
    const exported = {
      meta: { background: ACEX_HTML_BACKGROUND_BLACK },
      layouts: [
        {
          lineBatches: [
            {
              color: 0xffffff,
              colors: colors.slice()
            }
          ],
          meshBatches: [
            {
              color: 0xffffff,
              colors: colors.slice()
            }
          ]
        }
      ]
    } as unknown as AcExHtmlSnapshot

    acexHtmlRemapSnapshotForegroundForBackground(
      exported,
      ACEX_HTML_BACKGROUND_BLACK,
      ACEX_HTML_BACKGROUND_WHITE
    )

    expect(exported.layouts[0]!.lineBatches[0]!.color).toBe(0xffffff)
    expect(exported.layouts[0]!.meshBatches[0]!.color).toBe(0xffffff)
    const lineColors = exported.layouts[0]!.lineBatches[0]!.colors!
    expect(lineColors[0]).toBeCloseTo(0)
    expect(lineColors[1]).toBeCloseTo(0)
    expect(lineColors[2]).toBeCloseTo(0)
    expect(lineColors[3]).toBeCloseTo(1)
    expect(lineColors[4]).toBeCloseTo(1)
    expect(lineColors[5]).toBeCloseTo(1)
    expect(exported.layouts[0]!.meshBatches[0]!.colors![0]).toBeCloseTo(0)
  })

  it('remaps a grayscale packed vertex-colour buffer in place', () => {
    const colors = new Float32Array([0.95, 0.95, 0.95, 0.05, 0.05, 0.05])
    acexHtmlRemapVertexColorsBuffer(colors)
    expect(colors[0]).toBeCloseTo(0)
    expect(colors[1]).toBeCloseTo(0)
    expect(colors[2]).toBeCloseTo(0)
    expect(colors[3]).toBeCloseTo(1)
    expect(colors[4]).toBeCloseTo(1)
    expect(colors[5]).toBeCloseTo(1)
  })

  it('skips ink remap for true-color shade batches', () => {
    // colorwh.dwg shade meshes: flipping near-black shading made white rings.
    const colors = new Float32Array([
      1, 0, 0, // red
      0, 0, 0 // near-black shading — must stay black
    ])
    expect(
      acexHtmlShouldRemapBatchInk({ isForeground: false, colors })
    ).toBe(false)
    expect(acexHtmlShouldRemapBatchInk({ colors })).toBe(false)
    expect(
      acexHtmlShouldRemapBatchInk({ isForeground: true, colors })
    ).toBe(true)
  })

  it('remaps foreground ink even when a batch only has uniform colour', () => {
    const exported = snapshot({ lineColor: 0xffffff })
    exported.layouts[0]!.lineBatches[0]!.isForeground = true
    acexHtmlRemapSnapshotForegroundForBackground(
      exported,
      ACEX_HTML_BACKGROUND_WHITE,
      ACEX_HTML_BACKGROUND_BLACK
    )
    expect(exported.layouts[0]!.lineBatches[0]!.color).toBe(0x000000)
  })

  it('does not remap non-foreground mesh colours on canvas flip', () => {
    const colors = new Float32Array([0, 0, 0, 1, 0, 0])
    const exported = {
      meta: { background: ACEX_HTML_BACKGROUND_BLACK },
      layouts: [
        {
          lineBatches: [],
          meshBatches: [
            {
              color: 0xffffff,
              colors: colors.slice(),
              isForeground: false
            }
          ]
        }
      ]
    } as unknown as AcExHtmlSnapshot
    acexHtmlRemapSnapshotForegroundForBackground(
      exported,
      ACEX_HTML_BACKGROUND_WHITE,
      ACEX_HTML_BACKGROUND_BLACK
    )
    const meshColors = exported.layouts[0]!.meshBatches[0]!.colors!
    expect(meshColors[0]).toBeCloseTo(0)
    expect(meshColors[3]).toBeCloseTo(1)
  })

  it('remaps only near B/W verts in mixed FG + chromatic batches', () => {
    const colors = new Float32Array([
      1, 1, 1, // ACI-7 white → black on light→dark bake
      1, 0, 0 // absolute red must stay
    ])
    const exported = {
      meta: { background: ACEX_HTML_BACKGROUND_BLACK },
      layouts: [
        {
          lineBatches: [],
          meshBatches: [
            {
              color: 0xffffff,
              colors: colors.slice(),
              isForeground: true
            }
          ]
        }
      ]
    } as unknown as AcExHtmlSnapshot
    acexHtmlRemapSnapshotForegroundForBackground(
      exported,
      ACEX_HTML_BACKGROUND_WHITE,
      ACEX_HTML_BACKGROUND_BLACK
    )
    const meshColors = exported.layouts[0]!.meshBatches[0]!.colors!
    expect(meshColors[0]).toBeCloseTo(0)
    expect(meshColors[1]).toBeCloseTo(0)
    expect(meshColors[2]).toBeCloseTo(0)
    expect(meshColors[3]).toBeCloseTo(1)
    expect(meshColors[4]).toBeCloseTo(0)
    expect(meshColors[5]).toBeCloseTo(0)
  })

  it('stamps chromatic + retain-CPU flags for mixed FG vertex-colour batches', () => {
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true
    })
    acexHtmlStampViewerInkFlags(material, {
      isForeground: true,
      colors: new Float32Array([1, 1, 1, 1, 0, 0])
    })
    expect(material.userData.isForeground).toBe(true)
    expect(material.userData.acexSkipInkFlip).toBe(false)
    expect(material.userData.acexHasChromaticVertexColors).toBe(true)
    expect(material.userData.acexRetainVertexColorCpu).toBe(true)

    const shade = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true
    })
    acexHtmlStampViewerInkFlags(shade, {
      isForeground: false,
      colors: new Float32Array([1, 0, 0, 0, 0, 0])
    })
    expect(shade.userData.acexSkipInkFlip).toBe(true)
    expect(shade.userData.acexHasChromaticVertexColors).toBe(true)
    expect(shade.userData.acexRetainVertexColorCpu).toBe(false)
  })

  it('resolves space and treats anything else as black', () => {
    expect(acexHtmlResolveBackground(undefined)).toBe('black')
    expect(acexHtmlResolveBackground('black')).toBe('black')
    expect(acexHtmlResolveBackground('white')).toBe('white')
    expect(acexHtmlResolveBackground('space')).toBe('space')
    expect(acexHtmlLayoutBackground('space', true, 0xffffff)).toBe(
      ACEX_HTML_BACKGROUND_BLACK
    )
    expect(acexHtmlLayoutBackground('space', false, 0)).toBe(
      ACEX_HTML_BACKGROUND_WHITE
    )
    expect(acexHtmlLayoutBackground('black', false, 0x112233)).toBe(0x112233)
  })

  it('bakes model space black and paper space white', () => {
    const exported = {
      activeLayoutBtrId: 'paper',
      meta: { background: ACEX_HTML_BACKGROUND_WHITE },
      layouts: [
        {
          btrId: 'model',
          isModelSpace: true,
          lineBatches: [{ color: 0x101010 }],
          meshBatches: []
        },
        {
          btrId: 'paper',
          isModelSpace: false,
          lineBatches: [{ color: 0x101010 }],
          meshBatches: [{ color: 0xf0f0f0, texture: undefined }]
        }
      ]
    } as unknown as AcExHtmlSnapshot

    acexHtmlApplyBackground(exported, ACEX_HTML_BACKGROUND_WHITE, 'space')

    expect(exported.meta.backgroundMode).toBe('space')
    expect(exported.meta.background).toBe(ACEX_HTML_BACKGROUND_WHITE)
    expect(exported.layouts[0]!.lineBatches[0]!.color).toBe(0xffffff)
    expect(exported.layouts[1]!.lineBatches[0]!.color).toBe(0x101010)
    expect(exported.layouts[1]!.meshBatches[0]!.color).toBe(0xf0f0f0)
  })
})
