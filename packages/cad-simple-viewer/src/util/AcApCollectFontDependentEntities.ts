import {
  AcDbArcAlignedText,
  AcDbAttribute,
  AcDbAttributeDefinition,
  AcDbBlockReference,
  AcDbBlockTableRecord,
  type AcDbDatabase,
  AcDbDimension,
  type AcDbEntity,
  AcDbFcf,
  AcDbLeader,
  AcDbMLeader,
  AcDbMText,
  AcDbShape,
  AcDbTable,
  AcDbText
} from '@mlightcad/data-model'

/** DXF group 74 bit: embedded text. */
const COMPLEX_LTYPE_TEXT = 2
/** DXF group 74 bit: embedded shape. */
const COMPLEX_LTYPE_SHAPE = 4

/**
 * Collects layout-space entities whose drawn geometry depends on fonts.
 *
 * Used to refresh text after a font-mapping change without regenerating
 * linework. Block references are included when the referenced block (or a
 * nested block) contains font geometry. Curves with complex linetypes that
 * embed SHX text or shapes are included as well.
 *
 * @param database - Drawing to scan
 * @returns Top-level entities that must be reconverted
 */
export function acapCollectFontDependentEntities(
  database: AcDbDatabase
): AcDbEntity[] {
  const fontBlocks = collectBlocksWithFontContent(database)
  const complexLineTypes = collectComplexLineTypeNames(database)
  const entities: AcDbEntity[] = []
  const seen = new Set<string>()

  for (const block of database.tables.blockTable.newIterator()) {
    if (!isLayoutSpaceBlock(block)) continue
    for (const entity of block.newIterator()) {
      if (!entityDependsOnFonts(entity, fontBlocks, complexLineTypes)) {
        continue
      }
      const id = String(entity.objectId ?? '')
      if (id && seen.has(id)) continue
      if (id) seen.add(id)
      entities.push(entity)
    }
  }
  return entities
}

function isLayoutSpaceBlock(block: AcDbBlockTableRecord): boolean {
  const name = block.name ?? ''
  if (AcDbBlockTableRecord.isModelSapceName(name)) return true
  if (block.layoutId) return true
  const lower = name.toLowerCase()
  return lower === '*paper_space' || lower.startsWith('*paper_space')
}

function entityDependsOnFonts(
  entity: AcDbEntity,
  fontBlocks: Set<string>,
  complexLineTypes: Set<string>
): boolean {
  if (isFontGeometryEntity(entity)) return true
  if (entity instanceof AcDbBlockReference) {
    const blockName = (entity.blockName ?? '').trim().toLowerCase()
    if (blockName && fontBlocks.has(blockName)) return true
  }
  return entityUsesComplexLineType(entity, complexLineTypes)
}

function isFontGeometryEntity(entity: AcDbEntity): boolean {
  return (
    entity instanceof AcDbText ||
    entity instanceof AcDbMText ||
    entity instanceof AcDbShape ||
    entity instanceof AcDbAttribute ||
    entity instanceof AcDbAttributeDefinition ||
    entity instanceof AcDbArcAlignedText ||
    entity instanceof AcDbDimension ||
    entity instanceof AcDbLeader ||
    entity instanceof AcDbMLeader ||
    entity instanceof AcDbTable ||
    entity instanceof AcDbFcf
  )
}

function collectBlocksWithFontContent(database: AcDbDatabase): Set<string> {
  const fontBlocks = new Set<string>()
  const visiting = new Set<string>()

  const blockHasFonts = (blockName: string): boolean => {
    const key = blockName.trim().toLowerCase()
    if (!key) return false
    if (fontBlocks.has(key)) return true
    if (visiting.has(key)) return false
    visiting.add(key)
    const record = database.tables.blockTable.getAt(blockName)
    let found = false
    if (record) {
      for (const entity of record.newIterator()) {
        if (isFontGeometryEntity(entity)) {
          found = true
          break
        }
        if (entity instanceof AcDbBlockReference) {
          if (blockHasFonts(entity.blockName ?? '')) {
            found = true
            break
          }
        }
      }
    }
    visiting.delete(key)
    if (found) fontBlocks.add(key)
    return found
  }

  for (const block of database.tables.blockTable.newIterator()) {
    blockHasFonts(block.name ?? '')
  }
  return fontBlocks
}

function collectComplexLineTypeNames(database: AcDbDatabase): Set<string> {
  const names = new Set<string>()
  try {
    for (const record of database.tables.linetypeTable.newIterator()) {
      const pattern = record.linetype?.pattern
      if (patternUsesFont(pattern)) {
        names.add((record.name ?? '').trim().toLowerCase())
      }
    }
  } catch {
    return names
  }
  return names
}

function patternUsesFont(
  pattern:
    | Array<{
        elementTypeFlag?: number
        text?: string
        shapeNumber?: number
        shapeName?: string
      }>
    | undefined
): boolean {
  if (!pattern) return false
  for (const element of pattern) {
    const flag = element.elementTypeFlag ?? 0
    if ((flag & COMPLEX_LTYPE_TEXT) !== 0 && (element.text ?? '').length > 0) {
      return true
    }
    if (
      (flag & COMPLEX_LTYPE_SHAPE) !== 0 &&
      ((element.shapeNumber != null && element.shapeNumber !== 0) ||
        !!element.shapeName)
    ) {
      return true
    }
  }
  return false
}

function entityUsesComplexLineType(
  entity: AcDbEntity,
  complexLineTypes: Set<string>
): boolean {
  if (complexLineTypes.size === 0) return false
  const resolved = (entity.resolvedLineType ?? entity.lineType ?? '')
    .trim()
    .toLowerCase()
  return !!resolved && complexLineTypes.has(resolved)
}
