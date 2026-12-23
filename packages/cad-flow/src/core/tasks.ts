import type { FlowMessageKey } from '../i18n/messages.js'
import type { ExtractionTask } from './runner.js'

export type TabId = 'extraction' | 'generation' | 'modification' | 'conversion'

export interface TaskParam {
  key: string
  labelKey: FlowMessageKey
  type: 'select' | 'text' | 'password'
  options?: Array<{ value: string; labelKey: FlowMessageKey }>
  default: string
  /** Render only when another parameter holds one of `values`. */
  showWhen?: { key: string; values: string[] }
}

export interface FlowTask {
  id: string
  tab: TabId
  titleKey: FlowMessageKey
  hintKey: FlowMessageKey
  /** Parameters shown in the prompt box when this task is active. */
  params: TaskParam[]
  extraction?: ExtractionTask
  kind?:
    | 'restore-image'
    | 'modify-drawing'
    | 'auto-dimension'
    | 'pdf'
    | 'html'
    | 'png'
}

export const FLOW_TASKS: FlowTask[] = [
  {
    id: 'title-block',
    tab: 'extraction',
    titleKey: 'taskTitleBlock',
    hintKey: 'taskTitleBlockHint',
    extraction: 'title-block',
    params: []
  },
  {
    id: 'bom',
    tab: 'extraction',
    titleKey: 'taskBom',
    hintKey: 'taskBomHint',
    extraction: 'bom',
    params: []
  },
  {
    id: 'dimensions',
    tab: 'extraction',
    titleKey: 'taskDimensions',
    hintKey: 'taskDimensionsHint',
    extraction: 'dimensions',
    params: []
  },
  {
    id: 'summary',
    tab: 'extraction',
    titleKey: 'taskSummary',
    hintKey: 'taskSummaryHint',
    extraction: 'summary',
    params: [
      {
        key: 'profile',
        labelKey: 'paramProfile',
        type: 'select',
        options: [
          { value: 'overview', labelKey: 'profileOverview' },
          { value: 'handover', labelKey: 'profileHandover' },
          { value: 'review', labelKey: 'profileReview' },
          { value: 'quantity', labelKey: 'profileQuantity' },
          { value: 'archive', labelKey: 'profileArchive' },
          { value: 'health', labelKey: 'profileHealth' }
        ],
        default: 'overview'
      }
    ]
  },
  {
    id: 'restore-image',
    tab: 'generation',
    titleKey: 'taskRestoreImage',
    hintKey: 'taskRestoreImageHint',
    kind: 'restore-image',
    // DXF is the only supported output for now, so the composer shows no
    // format / drawing-type parameters for this task.
    params: []
  },
  {
    id: 'modify-drawing',
    tab: 'modification',
    titleKey: 'taskModifyDrawing',
    hintKey: 'taskModifyDrawingHint',
    kind: 'modify-drawing',
    // Edits run through execute_cad_script on the active writable drawing;
    // the user's instruction is the only required input.
    params: []
  },
  {
    id: 'auto-dimension',
    tab: 'modification',
    titleKey: 'taskAutoDimension',
    hintKey: 'taskAutoDimensionHint',
    kind: 'auto-dimension',
    // Optional instruction scopes what to dimension; empty means the default
    // full-drawing strategy via execute_cad_script on the writable active drawing.
    params: []
  },
  {
    id: 'to-pdf',
    tab: 'conversion',
    titleKey: 'taskPdf',
    hintKey: 'taskPdfHint',
    kind: 'pdf',
    // Mirrors AcExPdfExportOptions. 'display' framing is omitted because it
    // needs a host view's displayBox, which this headless path cannot supply.
    params: [
      {
        key: 'modelSpaceFit',
        labelKey: 'paramModelSpaceFit',
        type: 'select',
        options: [
          { value: 'smart', labelKey: 'fitSmart' },
          { value: 'extents', labelKey: 'fitExtents' }
        ],
        default: 'smart'
      },
      {
        key: 'exportLayouts',
        labelKey: 'paramExportLayouts',
        type: 'select',
        options: [
          { value: 'true', labelKey: 'optionYes' },
          { value: 'false', labelKey: 'optionNo' }
        ],
        default: 'true'
      },
      {
        key: 'exportEmptyLayouts',
        labelKey: 'paramExportEmptyLayouts',
        type: 'select',
        options: [
          { value: 'true', labelKey: 'optionYes' },
          { value: 'false', labelKey: 'optionNo' }
        ],
        default: 'false'
      },
      {
        key: 'textMode',
        labelKey: 'paramTextMode',
        type: 'select',
        options: [
          { value: 'text', labelKey: 'textModeText' },
          { value: 'vector', labelKey: 'textModeVector' }
        ],
        default: 'text'
      },
      {
        key: 'colorMode',
        labelKey: 'paramColorMode',
        type: 'select',
        options: [
          { value: 'color', labelKey: 'colorModeColor' },
          { value: 'monochrome', labelKey: 'colorModeMonochrome' }
        ],
        default: 'color'
      },
      {
        key: 'drawNoPlotLayers',
        labelKey: 'paramDrawNoPlotLayers',
        type: 'select',
        options: [
          { value: 'true', labelKey: 'optionYes' },
          { value: 'false', labelKey: 'optionNo' }
        ],
        default: 'false'
      }
    ]
  },
  {
    id: 'to-html',
    tab: 'conversion',
    titleKey: 'taskHtml',
    hintKey: 'taskHtmlHint',
    kind: 'html',
    // Mirrors AcApHtmlExportOptions. Packaging-specific options are hidden
    // until the matching exportFormat is selected.
    params: [
      {
        key: 'exportFormat',
        labelKey: 'paramExportFormat',
        type: 'select',
        options: [
          { value: 'single', labelKey: 'htmlFormatSingle' },
          { value: 'multi', labelKey: 'htmlFormatMulti' }
        ],
        default: 'single'
      },
      {
        key: 'background',
        labelKey: 'paramBackground',
        type: 'select',
        options: [
          { value: 'black', labelKey: 'backgroundBlack' },
          { value: 'white', labelKey: 'backgroundWhite' },
          { value: 'space', labelKey: 'backgroundSpace' }
        ],
        default: 'black'
      },
      {
        key: 'exportLayouts',
        labelKey: 'paramExportLayouts',
        type: 'select',
        options: [
          { value: 'true', labelKey: 'optionYes' },
          { value: 'false', labelKey: 'optionNo' }
        ],
        default: 'true'
      },
      {
        key: 'exportInvisibleLayers',
        labelKey: 'paramExportInvisibleLayers',
        type: 'select',
        options: [
          { value: 'true', labelKey: 'optionYes' },
          { value: 'false', labelKey: 'optionNo' }
        ],
        default: 'true'
      },
      {
        key: 'exportEmptyLayouts',
        labelKey: 'paramExportEmptyLayouts',
        type: 'select',
        options: [
          { value: 'true', labelKey: 'optionYes' },
          { value: 'false', labelKey: 'optionNo' }
        ],
        default: 'false'
      },
      {
        key: 'initialView',
        labelKey: 'paramInitialView',
        type: 'select',
        options: [
          { value: 'fit', labelKey: 'initialViewExtents' },
          { value: 'current', labelKey: 'initialViewCurrent' }
        ],
        default: 'fit'
      },
      {
        key: 'viewerMode',
        labelKey: 'paramViewerMode',
        type: 'select',
        options: [
          { value: 'measure', labelKey: 'viewerModeMeasure' },
          { value: 'view', labelKey: 'viewerModeView' }
        ],
        default: 'measure'
      },
      {
        key: 'enable3DNavigation',
        labelKey: 'paramEnable3DNavigation',
        type: 'select',
        options: [
          { value: 'true', labelKey: 'optionYes' },
          { value: 'false', labelKey: 'optionNo' }
        ],
        default: 'false'
      },
      {
        key: 'expiryDays',
        labelKey: 'paramExpiryDays',
        type: 'select',
        options: [
          { value: 'never', labelKey: 'expiryNever' },
          { value: '1', labelKey: 'expiry1Day' },
          { value: '7', labelKey: 'expiry7Days' },
          { value: '30', labelKey: 'expiry30Days' }
        ],
        default: 'never',
        showWhen: { key: 'exportFormat', values: ['single'] }
      },
      {
        key: 'password',
        labelKey: 'paramPassword',
        type: 'password',
        default: '',
        showWhen: { key: 'exportFormat', values: ['single'] }
      },
      {
        key: 'maxChunkMiB',
        labelKey: 'paramChunkSize',
        type: 'select',
        options: [
          { value: '1', labelKey: 'chunk1MiB' },
          { value: '4', labelKey: 'chunk4MiB' },
          { value: '10', labelKey: 'chunk10MiB' },
          { value: '32', labelKey: 'chunk32MiB' },
          { value: '64', labelKey: 'chunk64MiB' }
        ],
        default: '10',
        showWhen: { key: 'exportFormat', values: ['multi'] }
      },
      {
        key: 'compressChunks',
        labelKey: 'paramCompressChunks',
        type: 'select',
        options: [
          { value: 'true', labelKey: 'optionYes' },
          { value: 'false', labelKey: 'optionNo' }
        ],
        default: 'true',
        showWhen: { key: 'exportFormat', values: ['multi'] }
      }
    ]
  },
  {
    id: 'to-png',
    tab: 'conversion',
    titleKey: 'taskPng',
    hintKey: 'taskPngHint',
    kind: 'png',
    params: [
      {
        key: 'resolution',
        labelKey: 'paramResolution',
        type: 'select',
        options: [
          { value: '1', labelKey: 'resolution1x' },
          { value: '2', labelKey: 'resolution2x' }
        ],
        default: '1'
      }
    ]
  }
]

export function tasksForTab(tab: TabId): FlowTask[] {
  return FLOW_TASKS.filter(task => task.tab === tab)
}
