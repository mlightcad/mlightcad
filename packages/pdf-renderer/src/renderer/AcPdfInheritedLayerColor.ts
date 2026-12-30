import {
  AcDbBlockReference,
  type AcDbDatabase,
  AcDbDimension,
  AcDbLeader,
  AcDbMLeader,
  type AcGiSubEntityTraits
} from '@mlightcad/data-model'

import type { AcPdfOp, AcPdfRgb } from './AcPdfStyle.js'
import { rgbFromPacked } from './AcPdfStyle.js'
import { type AcPdfStyleContext, AcPdfStyleUtil } from './AcPdfStyleUtil.js'

/** Resolves block boundaries and inherited layer colours for one PDF export. */
export interface AcPdfInheritedLayerColors {
  /** Whether the database entity draws content through a block. */
  isBlock(objectId: string): boolean
  /** PDF colour of a layer, or `undefined` when the layer does not exist. */
  layerColor(layer: string): AcPdfRgb | undefined
  /** Layer colour for hatch pattern backgrounds, without contrast adjustment. */
  layerBackgroundColor(layer: string): AcPdfRgb | undefined
}

/**
 * Creates cached lookups for ByLayer colours inherited by layer-0 block content.
 *
 * @param db - Database being exported.
 * @param ctx - PDF style context defining paper and foreground colours.
 */
export function acPdfCreateInheritedLayerColors(
  db: AcDbDatabase,
  ctx: AcPdfStyleContext
): AcPdfInheritedLayerColors {
  const blocks = new Map<string, boolean>()
  const colors = new Map<string, AcPdfRgb | undefined>()
  const backgroundColors = new Map<string, AcPdfRgb | undefined>()
  const resolve = (
    layer: string,
    cache: Map<string, AcPdfRgb | undefined>,
    contrast: boolean
  ): AcPdfRgb | undefined => {
    if (!cache.has(layer)) {
      const record = db.tables.layerTable.getAt(layer)
      let rgb: AcPdfRgb | undefined
      if (record) {
        const traits = {
          color: record.color,
          layer,
          isBackgroundFill: false
        } as AcGiSubEntityTraits
        const packed = AcPdfStyleUtil.resolveRgb(traits, ctx, 'fill')
        rgb = rgbFromPacked(
          contrast ? AcPdfStyleUtil.contrastAgainstPaper(packed, ctx) : packed
        )
      }
      cache.set(layer, rgb)
    }
    return cache.get(layer)
  }
  return {
    isBlock(objectId) {
      let result = blocks.get(objectId)
      if (result === undefined) {
        const object =
          db.getObjectById(objectId) ??
          db.tables.blockTable.getEntityById(objectId)
        result =
          object instanceof AcDbBlockReference ||
          object instanceof AcDbDimension ||
          object instanceof AcDbLeader ||
          object instanceof AcDbMLeader
        blocks.set(objectId, result)
      }
      return result
    },
    layerColor(layer) {
      return resolve(layer, colors, true)
    },
    layerBackgroundColor(layer) {
      return resolve(layer, backgroundColors, false)
    }
  }
}

/**
 * Returns paint operations with layer-0 ByLayer colours replaced by `rgb`.
 * The input operations are shared between INSERT instances and stay unchanged.
 */
export function acPdfRecolorInheritedOps(
  ops: AcPdfOp[],
  rgb: AcPdfRgb,
  backgroundRgb: AcPdfRgb = rgb
): AcPdfOp[] {
  let result: AcPdfOp[] | undefined
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]!
    if (
      op.kind === 'image' ||
      op.kind === 'gradient' ||
      !op.style.inheritsLayerColor
    ) {
      continue
    }
    result ??= ops.slice()
    result[i] = {
      ...op,
      style: {
        ...op.style,
        rgb:
          op.kind === 'fill' && op.style.hatchBackground ? backgroundRgb : rgb,
        inheritsLayerColor: false
      }
    } as AcPdfOp
  }
  return result ?? ops
}
