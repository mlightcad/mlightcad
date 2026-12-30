import {
  AcCmColor,
  ACGI_DARK_THEME_FOREGROUND,
  ACGI_LIGHT_THEME_FOREGROUND
} from '@mlightcad/data-model'
import * as THREE from 'three'

import { getMaterialMetadata } from '../src/style/AcTrMaterialMetadata'
import { AcTrStyleManager } from '../src/style/AcTrStyleManager'
import { AcTrSubEntityTraitsUtil } from '../src/util/AcTrEntityTraitsUtil'

/** Back side of the ByLayer glyph fill of a layer with the given color. */
function backSideOfByLayerFill(
  styleManager: AcTrStyleManager,
  layerColor: AcCmColor
): THREE.MeshBasicMaterial {
  const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
  traits.layer = 'TEXT'
  traits.color.setByLayer()
  const front = styleManager.getMTextFillMaterial(
    traits,
    undefined,
    layerColor,
    layerColor.RGB
  )
  return styleManager.getBackSideVariant(front) as THREE.MeshBasicMaterial
}

describe('back side of a ByLayer glyph fill (mirrored block)', () => {
  it('has the color of the layer', () => {
    const green = new AcCmColor()
    green.colorIndex = 3

    const back = backSideOfByLayerFill(new AcTrStyleManager(), green)

    expect(back.side).toBe(THREE.BackSide)
    expect(back.color.getHex()).toBe(0x00ff00)
    expect(getMaterialMetadata(back).isForeground).toBe(false)
  })

  it('follows the background when the layer has ACI 7', () => {
    const styleManager = new AcTrStyleManager()
    styleManager.currentBackgroundColor = 0x000000

    const back = backSideOfByLayerFill(
      styleManager,
      new AcCmColor().setForeground()
    )
    expect(back.color.getHex()).toBe(ACGI_DARK_THEME_FOREGROUND)

    styleManager.currentBackgroundColor = 0xffffff
    expect(back.color.getHex()).toBe(ACGI_LIGHT_THEME_FOREGROUND)
  })

  it('keeps an explicit color', () => {
    const styleManager = new AcTrStyleManager()
    const traits = AcTrSubEntityTraitsUtil.createDefaultTraits()
    traits.color.colorIndex = 1

    const back = styleManager.getBackSideVariant(
      styleManager.getMTextFillMaterial(traits)
    ) as THREE.MeshBasicMaterial

    expect(back.side).toBe(THREE.BackSide)
    expect(back.color.getHex()).toBe(0xff0000)
    expect(getMaterialMetadata(back).isForeground).toBe(false)
  })
})
