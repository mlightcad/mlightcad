import {
  AcDbText,
  AcDbTextHorizontalMode,
  AcDbTextObjectContextData,
  AcDbTextVerticalMode,
  AcGePoint3d,
  AcGePoint3dLike,
  acgeTransformWcsPointToOcs,
  AcGiMTextAttachmentPoint
} from '@mlightcad/data-model'

/** Subset of `AcDbText.resolveAnnotativePresentation()` used on commit. */
export interface AcApTextEditorPresentation {
  height: number
  position: AcGePoint3dLike
  attachmentPoint: AcGiMTextAttachmentPoint
  preferred?: {
    isDefault: boolean
    contextData?: unknown
  }
}

/** Subset of `AcEdMTextEditorResult` needed to update a TEXT entity. */
export interface AcApTextEditorCommitResult {
  contents: string
  location: AcGePoint3dLike
  height: number
  attachmentPoint: AcGiMTextAttachmentPoint
}

/**
 * Maps an MTEXT attachment point to TEXT horizontal/vertical modes.
 *
 * Inverse of `AcDbText.resolveAttachmentPoint` for the standard 3×3 + baseline
 * matrix. TEXT Middle (`BaselineMid`) maps to `MIDDLE`; `MiddleCenter` is
 * CENTER + MIDDLE.
 */
export function acapTextModesFromAttachmentPoint(
  attachment: AcGiMTextAttachmentPoint
): {
  horizontal: AcDbTextHorizontalMode
  vertical: AcDbTextVerticalMode
} {
  switch (attachment) {
    case AcGiMTextAttachmentPoint.TopLeft:
      return {
        horizontal: AcDbTextHorizontalMode.LEFT,
        vertical: AcDbTextVerticalMode.TOP
      }
    case AcGiMTextAttachmentPoint.TopCenter:
      return {
        horizontal: AcDbTextHorizontalMode.CENTER,
        vertical: AcDbTextVerticalMode.TOP
      }
    case AcGiMTextAttachmentPoint.TopRight:
      return {
        horizontal: AcDbTextHorizontalMode.RIGHT,
        vertical: AcDbTextVerticalMode.TOP
      }
    case AcGiMTextAttachmentPoint.MiddleLeft:
      return {
        horizontal: AcDbTextHorizontalMode.LEFT,
        vertical: AcDbTextVerticalMode.MIDDLE
      }
    case AcGiMTextAttachmentPoint.MiddleCenter:
      return {
        horizontal: AcDbTextHorizontalMode.CENTER,
        vertical: AcDbTextVerticalMode.MIDDLE
      }
    case AcGiMTextAttachmentPoint.MiddleRight:
      return {
        horizontal: AcDbTextHorizontalMode.RIGHT,
        vertical: AcDbTextVerticalMode.MIDDLE
      }
    case AcGiMTextAttachmentPoint.BottomLeft:
      return {
        horizontal: AcDbTextHorizontalMode.LEFT,
        vertical: AcDbTextVerticalMode.BOTTOM
      }
    case AcGiMTextAttachmentPoint.BottomCenter:
      return {
        horizontal: AcDbTextHorizontalMode.CENTER,
        vertical: AcDbTextVerticalMode.BOTTOM
      }
    case AcGiMTextAttachmentPoint.BottomRight:
      return {
        horizontal: AcDbTextHorizontalMode.RIGHT,
        vertical: AcDbTextVerticalMode.BOTTOM
      }
    case AcGiMTextAttachmentPoint.BaselineCenter:
      return {
        horizontal: AcDbTextHorizontalMode.CENTER,
        vertical: AcDbTextVerticalMode.BASELINE
      }
    case AcGiMTextAttachmentPoint.BaselineRight:
      return {
        horizontal: AcDbTextHorizontalMode.RIGHT,
        vertical: AcDbTextVerticalMode.BASELINE
      }
    case AcGiMTextAttachmentPoint.BaselineMid:
      return {
        horizontal: AcDbTextHorizontalMode.MIDDLE,
        vertical: AcDbTextVerticalMode.BASELINE
      }
    case AcGiMTextAttachmentPoint.BaselineLeft:
    default:
      return {
        horizontal: AcDbTextHorizontalMode.LEFT,
        vertical: AcDbTextVerticalMode.BASELINE
      }
  }
}

/**
 * Converts the editor's on-screen (possibly annotative) height back to the
 * entity's stored model height.
 *
 * `openedDisplayHeight` is the height passed into the editor (from
 * `resolveAnnotativePresentation`). A no-op confirm keeps the stored height
 * unchanged even when CANNOSCALE scaled the display value.
 */
export function acapStoredHeightFromEditorDisplay(
  entityHeight: number,
  openedDisplayHeight: number,
  resultDisplayHeight: number
): number {
  if (!(resultDisplayHeight > 0) || !Number.isFinite(resultDisplayHeight)) {
    return entityHeight
  }
  if (!(openedDisplayHeight > 0) || !Number.isFinite(openedDisplayHeight)) {
    return resultDisplayHeight
  }
  // display = stored * (preferredFactor / defaultFactor); invert by ratio.
  return resultDisplayHeight * (entityHeight / openedDisplayHeight)
}

function acapTextUsesAlignmentAnchor(
  attachment: AcGiMTextAttachmentPoint
): boolean {
  return attachment !== AcGiMTextAttachmentPoint.BaselineLeft
}

/**
 * Same predicate `AcDbText.resolveAnnotativePresentation` uses when choosing
 * the per-scale context anchor (group 10 vs group 11 in context data).
 */
function acapTextContextUsesAlignmentAnchor(
  ctx: AcDbTextObjectContextData
): boolean {
  return (
    ctx.horizontalMode !== AcDbTextHorizontalMode.LEFT ||
    ctx.alignmentPoint.x !== 0 ||
    ctx.alignmentPoint.y !== 0 ||
    ctx.alignmentPoint.z !== 0
  )
}

/**
 * Writes an inline TEXT editor result onto an opened-for-write `AcDbText`.
 *
 * Handles annotative scale (height + per-scale context anchors) and maps the
 * editor justify control back to TEXT horizontal/vertical modes.
 */
export function acapCommitTextEditorResult(
  text: AcDbText,
  presentation: AcApTextEditorPresentation,
  result: AcApTextEditorCommitResult
): void {
  const storedHeight = text.height
  const attachmentChanged =
    result.attachmentPoint !== presentation.attachmentPoint
  if (attachmentChanged) {
    const modes = acapTextModesFromAttachmentPoint(result.attachmentPoint)
    text.horizontalMode = modes.horizontal
    text.verticalMode = modes.vertical
  }

  const finalAttachment = attachmentChanged
    ? result.attachmentPoint
    : presentation.attachmentPoint
  const entityUsesAlignment = acapTextUsesAlignmentAnchor(finalAttachment)
  const ocsAnchor = new AcGePoint3d(
    acgeTransformWcsPointToOcs(result.location, text.normal)
  )

  const preferred = presentation.preferred
  const ctx = preferred?.contextData
  if (preferred && ctx instanceof AcDbTextObjectContextData) {
    if (attachmentChanged) {
      ctx.horizontalMode = text.horizontalMode
    }
    // After a justify change, trust the new attachment. Otherwise write back
    // to the same context slot presentation.position was read from.
    const ctxUsesAlignment = attachmentChanged
      ? entityUsesAlignment
      : acapTextContextUsesAlignmentAnchor(ctx)
    if (ctxUsesAlignment) {
      ctx.alignmentPoint = ocsAnchor
    } else {
      ctx.position = ocsAnchor
    }
    // Default-scale context stays mirrored on the entity DXF groups 10/11.
    if (preferred.isDefault) {
      if (entityUsesAlignment) {
        text.alignmentPoint = ocsAnchor
      } else {
        text.position = ocsAnchor
      }
    }
  } else if (entityUsesAlignment) {
    text.alignmentPoint = ocsAnchor
  } else {
    text.position = ocsAnchor
  }

  text.textString = result.contents

  if (Number.isFinite(result.height) && result.height > 0) {
    text.height = acapStoredHeightFromEditorDisplay(
      storedHeight,
      presentation.height,
      result.height
    )
  }
}
