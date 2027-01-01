import {
  AcDbText,
  AcDbTextHorizontalMode,
  AcDbTextObjectContextData,
  AcDbTextVerticalMode,
  AcGePoint3d,
  AcGiMTextAttachmentPoint
} from '@mlightcad/data-model'

import {
  acapCommitTextEditorResult,
  acapStoredHeightFromEditorDisplay,
  acapTextModesFromAttachmentPoint
} from '../src/view/acapCommitTextEditorResult'

describe('acapTextModesFromAttachmentPoint', () => {
  it('maps the standard attachment matrix to TEXT modes', () => {
    expect(
      acapTextModesFromAttachmentPoint(AcGiMTextAttachmentPoint.BaselineLeft)
    ).toEqual({
      horizontal: AcDbTextHorizontalMode.LEFT,
      vertical: AcDbTextVerticalMode.BASELINE
    })
    expect(
      acapTextModesFromAttachmentPoint(AcGiMTextAttachmentPoint.TopCenter)
    ).toEqual({
      horizontal: AcDbTextHorizontalMode.CENTER,
      vertical: AcDbTextVerticalMode.TOP
    })
    expect(
      acapTextModesFromAttachmentPoint(AcGiMTextAttachmentPoint.MiddleCenter)
    ).toEqual({
      horizontal: AcDbTextHorizontalMode.CENTER,
      vertical: AcDbTextVerticalMode.MIDDLE
    })
    expect(
      acapTextModesFromAttachmentPoint(AcGiMTextAttachmentPoint.BaselineMid)
    ).toEqual({
      horizontal: AcDbTextHorizontalMode.MIDDLE,
      vertical: AcDbTextVerticalMode.BASELINE
    })
  })
})

describe('acapStoredHeightFromEditorDisplay', () => {
  it('keeps the stored height on a no-op confirm at a scaled display height', () => {
    expect(acapStoredHeightFromEditorDisplay(2.5, 250, 250)).toBeCloseTo(2.5, 6)
  })

  it('scales the stored height when the user changes the display height', () => {
    expect(acapStoredHeightFromEditorDisplay(2.5, 250, 500)).toBeCloseTo(5, 6)
  })

  it('passes through display height when not annotatively scaled', () => {
    expect(acapStoredHeightFromEditorDisplay(3, 3, 4)).toBeCloseTo(4, 6)
  })
})

describe('acapCommitTextEditorResult', () => {
  function makeText(options?: {
    height?: number
    horizontalMode?: AcDbTextHorizontalMode
    verticalMode?: AcDbTextVerticalMode
    position?: AcGePoint3d
    alignmentPoint?: AcGePoint3d
  }) {
    const text = new AcDbText()
    text.height = options?.height ?? 2.5
    text.textString = 'hello'
    text.position = options?.position ?? new AcGePoint3d(10, 20, 0)
    if (options?.horizontalMode != null) {
      text.horizontalMode = options.horizontalMode
    }
    if (options?.verticalMode != null) {
      text.verticalMode = options.verticalMode
    }
    if (options?.alignmentPoint) {
      text.alignmentPoint = options.alignmentPoint
    }
    return text
  }

  it('does not bake annotative display height into the entity height', () => {
    const text = makeText({ height: 2.5 })
    acapCommitTextEditorResult(
      text,
      {
        height: 250,
        position: { x: 10, y: 20, z: 0 },
        attachmentPoint: AcGiMTextAttachmentPoint.BaselineLeft
      },
      {
        contents: 'hello',
        location: { x: 10, y: 20, z: 0 },
        height: 250,
        attachmentPoint: AcGiMTextAttachmentPoint.BaselineLeft
      }
    )
    expect(text.height).toBeCloseTo(2.5, 6)
    expect(text.textString).toBe('hello')
  })

  it('writes alignmentPoint for non-LEFT/BASELINE TEXT', () => {
    const text = makeText({
      horizontalMode: AcDbTextHorizontalMode.CENTER,
      verticalMode: AcDbTextVerticalMode.TOP,
      alignmentPoint: new AcGePoint3d(30, 40, 0)
    })
    acapCommitTextEditorResult(
      text,
      {
        height: 2.5,
        position: { x: 30, y: 40, z: 0 },
        attachmentPoint: AcGiMTextAttachmentPoint.TopCenter
      },
      {
        contents: 'moved',
        location: { x: 50, y: 60, z: 0 },
        height: 2.5,
        attachmentPoint: AcGiMTextAttachmentPoint.TopCenter
      }
    )
    expect(text.alignmentPoint.x).toBeCloseTo(50, 6)
    expect(text.alignmentPoint.y).toBeCloseTo(60, 6)
    expect(text.textString).toBe('moved')
  })

  it('keeps TEXT Middle modes when confirming an unchanged BaselineMid edit', () => {
    const text = makeText({
      horizontalMode: AcDbTextHorizontalMode.MIDDLE,
      verticalMode: AcDbTextVerticalMode.BASELINE,
      alignmentPoint: new AcGePoint3d(30, 40, 0)
    })
    acapCommitTextEditorResult(
      text,
      {
        height: 2.5,
        position: { x: 30, y: 40, z: 0 },
        attachmentPoint: AcGiMTextAttachmentPoint.BaselineMid
      },
      {
        contents: 'middle',
        location: { x: 32, y: 42, z: 0 },
        height: 2.5,
        attachmentPoint: AcGiMTextAttachmentPoint.BaselineMid
      }
    )
    expect(text.horizontalMode).toBe(AcDbTextHorizontalMode.MIDDLE)
    expect(text.alignmentPoint.x).toBeCloseTo(32, 6)
    expect(text.alignmentPoint.y).toBeCloseTo(42, 6)
    expect(text.textString).toBe('middle')
  })

  it('maps a justify change back to TEXT modes and the correct anchor', () => {
    const text = makeText()
    acapCommitTextEditorResult(
      text,
      {
        height: 2.5,
        position: { x: 10, y: 20, z: 0 },
        attachmentPoint: AcGiMTextAttachmentPoint.BaselineLeft
      },
      {
        contents: 'justified',
        location: { x: 15, y: 25, z: 0 },
        height: 2.5,
        attachmentPoint: AcGiMTextAttachmentPoint.TopRight
      }
    )
    expect(text.horizontalMode).toBe(AcDbTextHorizontalMode.RIGHT)
    expect(text.verticalMode).toBe(AcDbTextVerticalMode.TOP)
    expect(text.alignmentPoint.x).toBeCloseTo(15, 6)
    expect(text.alignmentPoint.y).toBeCloseTo(25, 6)
    expect(text.textString).toBe('justified')
  })

  it('preserves ALIGNED mode when the attachment did not change', () => {
    const text = makeText({
      horizontalMode: AcDbTextHorizontalMode.ALIGNED
    })
    acapCommitTextEditorResult(
      text,
      {
        height: 2.5,
        position: { x: 10, y: 20, z: 0 },
        attachmentPoint: AcGiMTextAttachmentPoint.BaselineLeft
      },
      {
        contents: 'aligned',
        location: { x: 12, y: 22, z: 0 },
        height: 2.5,
        attachmentPoint: AcGiMTextAttachmentPoint.BaselineLeft
      }
    )
    expect(text.horizontalMode).toBe(AcDbTextHorizontalMode.ALIGNED)
    expect(text.position.x).toBeCloseTo(12, 6)
    expect(text.position.y).toBeCloseTo(22, 6)
  })

  it('writes per-scale context anchors for annotative TEXT', () => {
    const text = makeText({ height: 2.5 })
    const ctx = new AcDbTextObjectContextData()
    ctx.horizontalMode = AcDbTextHorizontalMode.CENTER
    ctx.position = new AcGePoint3d(1, 2, 0)
    ctx.alignmentPoint = new AcGePoint3d(100, 200, 0)

    acapCommitTextEditorResult(
      text,
      {
        height: 250,
        position: { x: 100, y: 200, z: 0 },
        attachmentPoint: AcGiMTextAttachmentPoint.BaselineCenter,
        preferred: { isDefault: false, contextData: ctx }
      },
      {
        contents: 'annotative',
        location: { x: 110, y: 210, z: 0 },
        height: 250,
        attachmentPoint: AcGiMTextAttachmentPoint.BaselineCenter
      }
    )

    expect(text.height).toBeCloseTo(2.5, 6)
    // Non-default scale: entity insertion stays put; context moves.
    expect(text.position.x).toBeCloseTo(10, 6)
    expect(text.position.y).toBeCloseTo(20, 6)
    expect(ctx.alignmentPoint.x).toBeCloseTo(110, 6)
    expect(ctx.alignmentPoint.y).toBeCloseTo(210, 6)
    expect(text.textString).toBe('annotative')
  })
})
