/**
 * Convention packs: what differs between industries and companies.
 *
 * The automations themselves are industry-agnostic ("find the frames, read the
 * title block, read the BOM"). What changes is vocabulary and layout: which
 * labels a title block uses, what a BOM's columns are called, which way BOM
 * rows run. A pack is data, so a new industry or a company standard is a new
 * pack, not a new automation.
 */

import { type EntitySnapshot,normalizeLabel, textItems } from './entities.js'

export interface FieldSpec {
  /** Stable key used in outputs, e.g. `drawingNumber`. */
  key: string
  /** Display name. */
  label: string
  /** Labels printed in a title block, and attribute tags, that mean this field. */
  aliases: string[]
  /** A frame without this field fails the completeness check. */
  required?: boolean
}

export interface ConventionPack {
  id: string
  name: string
  description: string
  titleBlock: { fields: FieldSpec[] }
  bom: {
    columns: FieldSpec[]
    /**
     * Which way item rows run from the header. GB/T 10609.2 puts the header at
     * the bottom and numbers items upwards; most schedules run downwards.
     */
    direction: 'up' | 'down' | 'auto'
  }
  /** Block names that are drawing frames / title blocks. */
  frameBlockPattern: RegExp
  /** Built in, or a company pack from the workspace's `.flow/conventions.json`. */
  source?: 'builtin' | 'workspace'
  /** For a company pack: the built-in pack it extends. */
  extends?: string
}

const field = (key: string, label: string, aliases: string[], required = false): FieldSpec => ({
  key,
  label,
  aliases,
  ...(required ? { required } : {})
})

/** Fields almost every title block has, in Chinese and English, with common attribute tags. */
const COMMON_TITLE_FIELDS: FieldSpec[] = [
  field('drawingNumber', '图号', ['图号', '图样代号', '图纸编号', '代号', 'DWG NO', 'DRAWING NO', 'DRAWING NUMBER', 'DWGNO', 'DWG_NO', 'DRAWINGNO'], true),
  field('title', '图名', ['图样名称', '图名', '名称', '图纸名称', 'TITLE', 'DWG NAME', 'DRAWING TITLE', 'DWG_NAME', 'NAME'], true),
  field('scale', '比例', ['比例', 'SCALE']),
  field('revision', '版本', ['版本', '版次', '修改版本', '版号', 'REV', 'REVISION']),
  field('date', '日期', ['日期', '出图日期', 'DATE']),
  field('designer', '设计', ['设计', '设计人', '制图', '绘图', 'DESIGNED', 'DRAWN', 'DRAWN BY', 'DESIGNER']),
  field('checker', '审核', ['审核', '校对', '审定', 'CHECKED', 'CHECKED BY', 'CHECKER']),
  field('approver', '批准', ['批准', 'APPROVED', 'APPROVED BY']),
  field('sheet', '张次', ['第张', '张次', '页次', 'SHEET'])
]

export const MECHANICAL_GB: ConventionPack = {
  id: 'mechanical-gb',
  name: '机械 · GB',
  description: '机械制图 GB/T 10609：标题栏含图号、名称、材料、比例、重量；明细表表头在下、序号自下而上。',
  titleBlock: {
    fields: [
      ...COMMON_TITLE_FIELDS,
      field('material', '材料', ['材料', '材料标记', 'MATERIAL', 'MAT']),
      field('weight', '重量', ['重量', '质量', 'WEIGHT', 'MASS'])
    ]
  },
  bom: {
    columns: [
      field('item', '序号', ['序号', '件号', 'ITEM', 'NO', 'POS'], true),
      field('partNumber', '代号', ['代号', '图号', '标准号', '零件号', 'PART NO', 'PART NUMBER', 'PARTNO']),
      field('name', '名称', ['名称', '零件名称', 'DESCRIPTION', 'NAME', 'PART NAME'], true),
      field('quantity', '数量', ['数量', '件数', 'QTY', 'QUANTITY'], true),
      field('material', '材料', ['材料', 'MATERIAL', 'MAT']),
      field('unitWeight', '单重', ['单重', '单件重量', 'UNIT WEIGHT']),
      field('totalWeight', '总重', ['总重', '总计重量', 'TOTAL WEIGHT']),
      field('remark', '备注', ['备注', 'REMARK', 'REMARKS', 'NOTE'])
    ],
    direction: 'up'
  },
  frameBlockPattern: /图框|标题栏|TK|FRAME|TITLE|BORDER|^A[0-4]/i
}

export const ARCHITECTURE_GB: ConventionPack = {
  id: 'architecture-gb',
  name: '建筑 · GB',
  description: '建筑/结构施工图：图签含工程名称、子项、专业、阶段、图号；门窗表、材料表表头在上。',
  titleBlock: {
    fields: [
      ...COMMON_TITLE_FIELDS,
      field('project', '工程名称', ['工程名称', '项目名称', 'PROJECT']),
      field('subProject', '子项', ['子项', '子项名称', '单体']),
      field('discipline', '专业', ['专业', 'DISCIPLINE']),
      field('phase', '阶段', ['设计阶段', '阶段', 'PHASE', 'STAGE'])
    ]
  },
  bom: {
    columns: [
      field('item', '编号', ['编号', '设计编号', '序号', 'NO', 'MARK'], true),
      field('name', '名称', ['名称', '类型', 'TYPE', 'NAME'], true),
      field('size', '洞口尺寸', ['洞口尺寸', '规格', '尺寸', 'SIZE']),
      field('quantity', '数量', ['数量', '樘数', '合计', 'QTY'], true),
      field('reference', '图集', ['图集名称', '采用标准图集', '图集', 'REFERENCE']),
      field('remark', '备注', ['备注', 'REMARK'])
    ],
    direction: 'down'
  },
  frameBlockPattern: /图框|图签|TK|FRAME|TITLE|BORDER|^A[0-4]/i
}

export const GENERIC: ConventionPack = {
  id: 'generic',
  name: '通用',
  description: '不区分行业的通用约定：常见的中英文标题栏字段和明细表列名，行方向自动判断。',
  titleBlock: { fields: [...COMMON_TITLE_FIELDS, field('material', '材料', ['材料', 'MATERIAL'])] },
  bom: {
    columns: [
      ...MECHANICAL_GB.bom.columns.filter((c) => c.key !== 'unitWeight' && c.key !== 'totalWeight')
    ],
    direction: 'auto'
  },
  frameBlockPattern: /图框|图签|标题栏|TK|FRAME|TITLE|BORDER|^A[0-4]/i
}

export const CONVENTIONS: readonly ConventionPack[] = [MECHANICAL_GB, ARCHITECTURE_GB, GENERIC]

export function conventionById(id: string | undefined, packs: readonly ConventionPack[] = CONVENTIONS): ConventionPack | undefined {
  return packs.find((pack) => pack.id === id)
}

export interface ConventionGuess {
  convention: ConventionPack
  /** Distinct aliases of the pack found among the drawing's texts and tags. */
  score: number
  confidence: 'high' | 'medium' | 'low'
}

/**
 * Picks the pack whose vocabulary the drawing uses most. Scores count
 * distinct pack-specific labels found as whole texts or attribute tags;
 * `generic` wins ties and empty drawings, and a company pack wins a tie with
 * the built-in pack it extends (it is a superset, and the team chose it).
 */
export function detectConvention(entities: readonly EntitySnapshot[], packs: readonly ConventionPack[] = CONVENTIONS): ConventionGuess {
  const labels = new Set<string>()
  for (const item of textItems(entities)) {
    labels.add(normalizeLabel(item.text))
    if (item.tag) labels.add(normalizeLabel(item.tag))
  }
  const scoreOf = (pack: ConventionPack) => {
    const aliases = new Set(
      [...pack.titleBlock.fields, ...pack.bom.columns].flatMap((f) => f.aliases.map(normalizeLabel))
    )
    let score = 0
    for (const alias of aliases) if (labels.has(alias)) score += 1
    return score
  }
  const genericScore = scoreOf(GENERIC)
  let best: ConventionGuess = { convention: GENERIC, score: genericScore, confidence: 'low' }
  for (const pack of packs) {
    if (pack.id === GENERIC.id) continue
    const score = scoreOf(pack)
    // A specific pack must beat generic, i.e. its own vocabulary must show up.
    const wins = score > best.score || (score === best.score && pack.source === 'workspace' && best.convention.source !== 'workspace')
    if (score > genericScore && wins) best = { convention: pack, score, confidence: 'low' }
  }
  best.confidence = best.score - genericScore >= 3 ? 'high' : best.score - genericScore >= 1 ? 'medium' : 'low'
  return best
}
