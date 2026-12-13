import type { FlowMessageKey } from '../i18n/messages.js'
import type { ExtractionTask } from './runner.js'

export type TabId = 'extraction' | 'generation' | 'conversion'

export interface TaskParam {
  key: string
  labelKey: FlowMessageKey
  type: 'select' | 'text'
  options?: Array<{ value: string; labelKey: FlowMessageKey }>
  default: string
}

export interface FlowTask {
  id: string
  tab: TabId
  titleKey: FlowMessageKey
  hintKey: FlowMessageKey
  /** Parameters shown in the prompt box when this task is active. */
  params: TaskParam[]
  extraction?: ExtractionTask
  kind?: 'restore-image' | 'pdf' | 'html' | 'png'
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
    id: 'to-pdf',
    tab: 'conversion',
    titleKey: 'taskPdf',
    hintKey: 'taskPdfHint',
    kind: 'pdf',
    params: []
  },
  {
    id: 'to-html',
    tab: 'conversion',
    titleKey: 'taskHtml',
    hintKey: 'taskHtmlHint',
    kind: 'html',
    params: []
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
