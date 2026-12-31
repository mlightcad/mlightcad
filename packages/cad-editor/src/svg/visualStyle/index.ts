import type { AcApMeshVisualStyleKind } from '@mlightcad/cad-simple-viewer'

import visualStyle2dWireframe from './visualStyle2dWireframe.svg?raw'
import visualStyleConceptual from './visualStyleConceptual.svg?raw'
import visualStyleGouraud from './visualStyleGouraud.svg?raw'
import visualStyleRealistic from './visualStyleRealistic.svg?raw'
import visualStyleShaded from './visualStyleShaded.svg?raw'
import visualStyleShadedWithEdges from './visualStyleShadedWithEdges.svg?raw'
import visualStyleShadesOfGray from './visualStyleShadesOfGray.svg?raw'
import visualStyleWireframe3d from './visualStyleWireframe3d.svg?raw'

/** Raw SVG markup for visual style gallery thumbnails (AutoCAD-style). */
export const VISUAL_STYLE_PREVIEW_SVG_RAW: Record<
  AcApMeshVisualStyleKind,
  string
> = {
  '2dWireframe': visualStyle2dWireframe,
  Wireframe: visualStyleWireframe3d,
  Gouraud: visualStyleGouraud,
  Realistic: visualStyleRealistic,
  Conceptual: visualStyleConceptual,
  Shaded: visualStyleShaded,
  ShadedWithEdges: visualStyleShadedWithEdges,
  ShadesOfGray: visualStyleShadesOfGray
}
