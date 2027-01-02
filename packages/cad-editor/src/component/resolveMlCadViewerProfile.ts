import {
  type AcApOpenViewMode,
  type AcApProfile,
  type AcApProfileName,
  acapResolveProfile,
  type AcApTextLoadingMode,
  AcEdOpenMode
} from '@mlightcad/cad-simple-viewer'
import {
  ACDB_DRAW_CIRCLE_SIDES_DRAFT,
  ACGI_PAPER_SPACE_BACKGROUND
} from '@mlightcad/data-model'

/**
 * Host props that a product profile may fill in when omitted.
 */
export interface MlCadViewerProfileProps {
  profile?: AcApProfileName | AcApProfile
  mode?: AcEdOpenMode
  disableExport?: boolean
  useMainThreadDraw?: boolean
  drawNoPlotLayers?: boolean
  progressiveRendering?: boolean
  textLoading?: AcApTextLoadingMode
  circleSides?: number
  paperSpaceBackground?: number
  openViewMode?: AcApOpenViewMode
}

/**
 * Props resolved against a profile and today's cad-editor defaults.
 */
export interface MlCadViewerResolvedProfileProps {
  profile?: AcApProfile
  mode: AcEdOpenMode
  disableExport: boolean
  useMainThreadDraw: boolean
  drawNoPlotLayers: boolean
  progressiveRendering: boolean
  textLoading: AcApTextLoadingMode
  circleSides: number
  paperSpaceBackground: number
  openViewMode?: AcApOpenViewMode
}

/**
 * Resolves `MlCadViewer` props against an optional product profile.
 *
 * Explicit props win. When `profile` is omitted, the result matches the
 * historical cad-editor defaults (`Write`, main-thread draw, background
 * text loading, and so on).
 *
 * @param props - Raw component props.
 */
export function resolveMlCadViewerProfile(
  props: MlCadViewerProfileProps
): MlCadViewerResolvedProfileProps {
  const profile = acapResolveProfile(props.profile)
  return {
    profile,
    mode: props.mode ?? profile?.open?.mode ?? AcEdOpenMode.Write,
    disableExport:
      props.disableExport ?? profile?.docManager?.disableExport ?? false,
    useMainThreadDraw:
      props.useMainThreadDraw ?? profile?.docManager?.useMainThreadDraw ?? true,
    drawNoPlotLayers:
      props.drawNoPlotLayers ?? profile?.open?.drawNoPlotLayers ?? true,
    progressiveRendering:
      props.progressiveRendering ??
      profile?.open?.progressiveRendering ??
      false,
    textLoading:
      props.textLoading ?? profile?.open?.textLoading ?? 'background',
    circleSides:
      props.circleSides ??
      profile?.open?.circleSides ??
      ACDB_DRAW_CIRCLE_SIDES_DRAFT,
    paperSpaceBackground:
      props.paperSpaceBackground ??
      profile?.background?.paper ??
      ACGI_PAPER_SPACE_BACKGROUND,
    openViewMode: props.openViewMode ?? profile?.open?.openViewMode
  }
}
