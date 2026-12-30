import {
  AcDbDatabase,
  AcDbVisualStyle,
  AcGiRenderMode,
  AcGiVisualStyleType
} from '@mlightcad/data-model'

/**
 * Named visual styles exposed by SHADEMODE / VSCURRENT.
 *
 * Canonical AutoCAD dictionary names / types are used so drawings round-trip.
 */
export type AcApMeshVisualStyleKind =
  | '2dWireframe'
  | 'Wireframe'
  | 'Gouraud'
  | 'Realistic'
  | 'Conceptual'
  | 'Shaded'
  | 'ShadedWithEdges'
  | 'ShadesOfGray'

export interface AcApMeshVisualStylePreset {
  /** `ACAD_VISUALSTYLE` dictionary key / style description. */
  name: string
  type: AcGiVisualStyleType
  /** Legacy VPORT `renderMode` (DXF 281) kept in sync with the visual style. */
  renderMode: AcGiRenderMode
  /** Face lighting model written on newly created styles (DXF 71). */
  faceLightingModel: number
  /** Per-vertex lighting on newly created styles (DXF 72). */
  faceLightingQuality: number
  /** Face colour mode; `4` is AutoCAD mono / shades of gray (DXF 73). */
  faceColorMode: number
}

/** Presets that affect mesh wireframe vs shaded drawing. */
export const ACAP_MESH_VISUAL_STYLE_PRESETS: Record<
  AcApMeshVisualStyleKind,
  AcApMeshVisualStylePreset
> = {
  '2dWireframe': {
    name: '2dWireframe',
    type: AcGiVisualStyleType.Wireframe2D,
    renderMode: AcGiRenderMode.OPTIMIZED_2D,
    faceLightingModel: 0,
    faceLightingQuality: 0,
    faceColorMode: 0
  },
  Wireframe: {
    name: 'Wireframe',
    type: AcGiVisualStyleType.Wireframe3D,
    renderMode: AcGiRenderMode.WIREFRAME,
    faceLightingModel: 0,
    faceLightingQuality: 0,
    faceColorMode: 0
  },
  Gouraud: {
    name: 'Gouraud',
    type: AcGiVisualStyleType.Gouraud,
    renderMode: AcGiRenderMode.GOURAUD_SHADED,
    faceLightingModel: 2,
    faceLightingQuality: 2,
    faceColorMode: 1
  },
  Realistic: {
    name: 'Realistic',
    type: AcGiVisualStyleType.Realistic,
    renderMode: AcGiRenderMode.GOURAUD_SHADED,
    faceLightingModel: 2,
    faceLightingQuality: 2,
    faceColorMode: 1
  },
  Conceptual: {
    name: 'Conceptual',
    type: AcGiVisualStyleType.Conceptual,
    renderMode: AcGiRenderMode.GOURAUD_SHADED,
    faceLightingModel: 3,
    faceLightingQuality: 2,
    faceColorMode: 1
  },
  Shaded: {
    name: 'Shaded',
    type: AcGiVisualStyleType.Shaded,
    renderMode: AcGiRenderMode.GOURAUD_SHADED,
    faceLightingModel: 2,
    faceLightingQuality: 2,
    faceColorMode: 1
  },
  ShadedWithEdges: {
    name: 'Shaded with Edges',
    type: AcGiVisualStyleType.ShadedWithEdges,
    renderMode: AcGiRenderMode.GOURAUD_SHADED_WITH_WIREFRAME,
    faceLightingModel: 2,
    faceLightingQuality: 2,
    faceColorMode: 1
  },
  ShadesOfGray: {
    name: 'Shades of Gray',
    type: AcGiVisualStyleType.ShadesOfGray,
    renderMode: AcGiRenderMode.GOURAUD_SHADED,
    faceLightingModel: 2,
    faceLightingQuality: 2,
    faceColorMode: 4
  }
}

/**
 * Applies AutoCAD-like SHADEMODE / VSCURRENT state to the active viewport.
 */
export class AcApVisualStyleService {
  /**
   * Resolves which preset is active on the current VPORT.
   *
   * Prefers the named visual style; falls back to legacy `renderMode`.
   */
  static currentKind(db: AcDbDatabase): AcApMeshVisualStyleKind {
    const vport = db.tables.viewportTable.getActiveVport()
    if (!vport) return '2dWireframe'

    const vsId = vport.visualStyleObjectId ?? ''
    if (vsId) {
      // Soft-pointer: use getObjectById only. openObjectForRead goes through the
      // active command transaction and throws lookupObject(<id>) not found when
      // the visual-style handle is dangling (common after DWG/DXF conversion).
      const style = db.getObjectById(vsId)
      if (style instanceof AcDbVisualStyle) {
        return kindFromVisualStyle(style)
      }
    }

    return kindFromRenderMode(vport.renderMode)
  }

  /**
   * Ensures a named visual style exists and assigns it (plus matching
   * `renderMode`) to the active VPORT.
   *
   * @returns The applied preset.
   */
  static applyKind(
    db: AcDbDatabase,
    kind: AcApMeshVisualStyleKind
  ): AcApMeshVisualStylePreset {
    const preset = ACAP_MESH_VISUAL_STYLE_PRESETS[kind]
    const style = this.ensureVisualStyle(db, preset)
    const vport = db.ensureActiveVport()
    vport.visualStyleObjectId = style.objectId
    vport.renderMode = preset.renderMode
    return preset
  }

  /**
   * Finds or creates an `AcDbVisualStyle` under `ACAD_VISUALSTYLE`.
   *
   * Lookup is case-insensitive on the dictionary key and description. Existing
   * styles are reused as-is so drawing-specific customizations are preserved.
   */
  static ensureVisualStyle(
    db: AcDbDatabase,
    preset: AcApMeshVisualStylePreset
  ): AcDbVisualStyle {
    const existing = this.findVisualStyle(db, preset.name)
    if (existing) return existing

    const style = new AcDbVisualStyle()
    style.description = preset.name
    style.type = preset.type
    style.faceLightingModel = preset.faceLightingModel
    style.faceLightingQuality = preset.faceLightingQuality
    style.faceColorMode = preset.faceColorMode
    db.objects.visualStyle.setAt(preset.name, style)
    return style
  }

  /**
   * Case-insensitive lookup in the visual style dictionary.
   */
  static findVisualStyle(
    db: AcDbDatabase,
    name: string
  ): AcDbVisualStyle | undefined {
    const target = name.trim().toLowerCase()
    if (!target) return undefined
    for (const [key, object] of db.objects.visualStyle.entries()) {
      if (!(object instanceof AcDbVisualStyle)) continue
      if (key.toLowerCase() === target) return object
      if (object.description.trim().toLowerCase() === target) return object
    }
    return undefined
  }
}

function kindFromVisualStyle(style: AcDbVisualStyle): AcApMeshVisualStyleKind {
  if (style.is2dWireframe()) return '2dWireframe'
  if (style.isWireframe()) return 'Wireframe'

  switch (style.type) {
    case AcGiVisualStyleType.Realistic:
      return 'Realistic'
    case AcGiVisualStyleType.Conceptual:
      return 'Conceptual'
    case AcGiVisualStyleType.Shaded:
      return 'Shaded'
    case AcGiVisualStyleType.ShadedWithEdges:
    case AcGiVisualStyleType.GouraudWithEdges:
    case AcGiVisualStyleType.FlatWithEdges:
      return 'ShadedWithEdges'
    case AcGiVisualStyleType.ShadesOfGray:
      return 'ShadesOfGray'
    case AcGiVisualStyleType.Gouraud:
      return 'Gouraud'
    default:
      break
  }

  const name = style.description.trim().toLowerCase()
  if (name === 'realistic') return 'Realistic'
  if (name === 'conceptual') return 'Conceptual'
  if (name === 'shaded') return 'Shaded'
  if (name === 'shadedwithedges' || name === 'shaded with edges') {
    return 'ShadedWithEdges'
  }
  if (name === 'shadesofgray' || name === 'shades of gray') {
    return 'ShadesOfGray'
  }
  if (name === 'gouraud') return 'Gouraud'
  return 'Shaded'
}

function kindFromRenderMode(
  mode: AcGiRenderMode | number | undefined
): AcApMeshVisualStyleKind {
  if (mode === AcGiRenderMode.WIREFRAME) return 'Wireframe'
  if (mode === AcGiRenderMode.OPTIMIZED_2D || mode == null) return '2dWireframe'
  if (
    mode === AcGiRenderMode.GOURAUD_SHADED_WITH_WIREFRAME ||
    mode === AcGiRenderMode.FLAT_SHADED_WITH_WIREFRAME
  ) {
    return 'ShadedWithEdges'
  }
  if (mode === AcGiRenderMode.GOURAUD_SHADED) return 'Gouraud'
  return 'Shaded'
}
