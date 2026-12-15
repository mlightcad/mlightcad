import { AcCmColor } from '@mlightcad/data-model'

/**
 * Describes basic layer state information within the editor view.
 *
 * Contains the layer's display name and common visibility/freeze flags.
 * @public
 */
export interface AcEdLayerInfo {
  /**
   * Human-readable layer name.
   */
  name: string
  /**
   * When true, the layer is frozen (entities are hidden from display and don't participate regen.).
   */
  isFrozen: boolean
  /**
   * When true, the layer is turned off (entities are hidden from display but still participate regen).
   */
  isOff: boolean
  /**
   * Layer color
   */
  color: AcCmColor
}

/**
 * Builds a scene layer stub matching AutoCAD's defaults for an undeclared
 * layer (color 7, on, thawed). Used when an entity references a layer that
 * is not yet registered in the scene layer map.
 */
export function acedCreateDefaultLayerInfo(name: string): AcEdLayerInfo {
  const color = new AcCmColor()
  color.colorIndex = 7
  return {
    name,
    isFrozen: false,
    isOff: false,
    color
  }
}
