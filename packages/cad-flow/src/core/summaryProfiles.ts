/**
 * summarize-drawing profile ids and labels. Kept free of Node APIs so the
 * web client can import them without pulling the summariser into the browser
 * bundle.
 */

export const SUMMARY_PROFILES = ['overview', 'handover', 'review', 'quantity', 'archive', 'health'] as const
export type SummaryProfile = (typeof SUMMARY_PROFILES)[number]

export const PROFILE_LABELS: Record<SummaryProfile, string> = {
  overview: '快速总览',
  handover: '设计交接',
  review: '审图校审',
  quantity: '造价采购',
  archive: '归档检索',
  health: '文件健康度'
}
