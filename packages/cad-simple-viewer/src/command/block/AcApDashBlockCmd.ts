import {
  AcDbBlockTableRecord,
  AcDbBlockTableRecordFlag,
  AcGePoint3d
} from '@mlightcad/data-model'

// Leaf imports: avoid app/command barrel cycle with AcApDocManager.registerCommands.
import type { AcApContext } from '../../app/AcApContext.js'
import { AcApDocManager } from '../../app/AcApDocManager.js'
import { AcEdCommand } from '../../editor/command/AcEdCommand.js'
import { AcEdPromptKeywordOptions } from '../../editor/input/prompt/AcEdPromptKeywordOptions.js'
import { AcEdPromptPointOptions } from '../../editor/input/prompt/AcEdPromptPointOptions.js'
import { AcEdPromptStatus } from '../../editor/input/prompt/AcEdPromptStatus.js'
import { AcEdPromptStringOptions } from '../../editor/input/prompt/AcEdPromptStringOptions.js'
import { AcEdOpenMode } from '../../editor/view/AcEdOpenMode.js'
import { AcApI18n } from '../../i18n/index.js'
import { resolveSelectedEntities } from '../../service/AcApEntitySelection.js'
import { acapRunDatabaseEdit } from '../../util/AcApDatabaseEdit.js'
import {
  type AcApBlockRetention,
  acapDefineBlock,
  acapFindLayoutInsertsDependingOnBlock,
  acapValidateBlockName
} from './AcApDefineBlock.js'

/**
 * Formats `jig.block.<key>` and substitutes `{name}` / `{count}` placeholders.
 */
function blockT(
  key: string,
  vars: Record<string, string | number> = {}
): string {
  let text = AcApI18n.t(`jig.block.${key}`)
  for (const [name, value] of Object.entries(vars)) {
    text = text.split(`{${name}}`).join(String(value))
  }
  return text
}

/**
 * `-BLOCK` / CLI `BLOCK`: create or redefine a block definition from selected
 * objects (AutoCAD command-line prompts).
 */
export class AcApDashBlockCmd extends AcEdCommand {
  constructor() {
    super()
    this.mode = AcEdOpenMode.Write
  }

  async execute(context: AcApContext) {
    const editor = AcApDocManager.instance.editor
    const db = context.doc.database

    const name = await this.promptBlockName(context)
    if (!name) return

    const existing = db.tables.blockTable.getAt(name)
    let redefine = false
    if (existing) {
      const ok = await this.promptYesNo(blockT('redefine', { name }), false)
      if (ok === undefined) return
      if (!ok) return
      redefine = true
    }

    const basePoint = await this.promptBasePoint()
    if (!basePoint) return

    const annotative = await this.promptYesNo(blockT('annotative'), false)
    if (annotative === undefined) return

    const retention = await this.promptRetention()
    if (!retention) return

    const selected = await resolveSelectedEntities(context, {
      promptKey: '-block'
    })
    if (!selected || selected.entities.length === 0) {
      editor.showMessage(blockT('noObjects'), 'warning')
      return
    }

    try {
      let redefined = false
      acapRunDatabaseEdit(db, 'BLOCK', () => {
        // On redefine, omit scale/explode/units/comments so existing BTR
        // settings are preserved; annotative is still prompted above.
        const result = acapDefineBlock(db, {
          name,
          entities: selected.entities,
          basePoint,
          retention,
          redefine,
          annotative,
          ...(redefine
            ? {}
            : {
                blockInsertUnits: db.insunits,
                comments: ''
              })
        })
        redefined = result.redefined
      })
      if (redefined) {
        const inserts = acapFindLayoutInsertsDependingOnBlock(db, name)
        if (inserts.length > 0) {
          context.view.updateEntity(inserts)
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('Circular')) {
        editor.showMessage(blockT('circularRef', { name }), 'warning')
      } else {
        editor.showMessage(message, 'error')
      }
    }
  }

  private async promptBlockName(
    context: AcApContext
  ): Promise<string | undefined> {
    const editor = AcApDocManager.instance.editor
    for (;;) {
      const prompt = new AcEdPromptStringOptions(blockT('blockName'))
      prompt.allowSpaces = true
      const result = await editor.getString(prompt)
      if (
        result.status === AcEdPromptStatus.Cancel ||
        result.status === AcEdPromptStatus.Error
      ) {
        return undefined
      }
      const raw = (result.stringResult ?? '').trim()
      if (!raw) {
        editor.showMessage(blockT('nameEmpty'), 'warning')
        continue
      }
      if (raw === '?') {
        this.listBlocks(context)
        continue
      }
      const reason = acapValidateBlockName(context.doc.database, raw, {
        allowExisting: true
      })
      if (reason === 'empty') {
        editor.showMessage(blockT('nameEmpty'), 'warning')
        continue
      }
      if (reason === 'invalid' || reason === 'reserved') {
        editor.showMessage(blockT('nameInvalid', { name: raw }), 'warning')
        continue
      }
      if (reason === 'xref') {
        editor.showMessage(blockT('nameXref', { name: raw }), 'warning')
        continue
      }
      return raw
    }
  }

  private listBlocks(context: AcApContext) {
    const editor = AcApDocManager.instance.editor
    const lines: string[] = []
    let user = 0
    let xrefs = 0
    let dependent = 0
    let unnamed = 0
    for (const record of context.doc.database.tables.blockTable.newIterator()) {
      const name = record.name
      if (AcDbBlockTableRecord.isModelSapceName(name)) continue
      if (AcDbBlockTableRecord.isPaperSapceName(name)) continue
      if (name.startsWith('*')) {
        unnamed++
        continue
      }
      if (record.isXref) {
        xrefs++
        lines.push(`${name}  Xref`)
        continue
      }
      if (
        (record.flags & AcDbBlockTableRecordFlag.ExternallyDependent) !== 0
      ) {
        dependent++
        lines.push(`${name}  xdep`)
        continue
      }
      user++
      lines.push(name)
    }
    if (lines.length === 0) {
      editor.showMessage(blockT('listEmpty'), 'info')
    } else {
      for (const line of lines) {
        editor.showMessage(line, 'info')
      }
    }
    editor.showMessage(
      blockT('listSummary', { user, xrefs, dependent, unnamed }),
      'info'
    )
  }

  private async promptBasePoint(): Promise<AcGePoint3d | undefined> {
    const prompt = new AcEdPromptPointOptions(blockT('basePoint'))
    const result = await AcApDocManager.instance.editor.getPoint(prompt)
    if (result.status !== AcEdPromptStatus.OK || !result.value) {
      return undefined
    }
    return new AcGePoint3d(result.value)
  }

  private async promptRetention(): Promise<AcApBlockRetention | undefined> {
    const prompt = new AcEdPromptKeywordOptions(blockT('mode'))
    prompt.allowNone = true
    const add = (key: 'convert' | 'retain' | 'delete') => {
      const base = `jig.block.keywords.${key}`
      const keyword = prompt.keywords.add(
        AcApI18n.t(`${base}.display`),
        AcApI18n.t(`${base}.global`),
        AcApI18n.t(`${base}.local`)
      )
      if (key === 'convert') prompt.keywords.default = keyword
    }
    add('convert')
    add('retain')
    add('delete')
    const result = await AcApDocManager.instance.editor.getKeywords(prompt)
    if (result.status === AcEdPromptStatus.None) return 'convert'
    if (
      result.status !== AcEdPromptStatus.OK &&
      result.status !== AcEdPromptStatus.Keyword
    ) {
      return undefined
    }
    const value = (result.stringResult ?? 'Convert').toLowerCase()
    if (value === 'retain') return 'retain'
    if (value === 'delete') return 'delete'
    return 'convert'
  }

  private async promptYesNo(
    message: string,
    defaultYes: boolean
  ): Promise<boolean | undefined> {
    const prompt = new AcEdPromptKeywordOptions(message)
    prompt.allowNone = true
    const yes = prompt.keywords.add(
      AcApI18n.t('jig.block.keywords.yes.display'),
      AcApI18n.t('jig.block.keywords.yes.global'),
      AcApI18n.t('jig.block.keywords.yes.local')
    )
    const no = prompt.keywords.add(
      AcApI18n.t('jig.block.keywords.no.display'),
      AcApI18n.t('jig.block.keywords.no.global'),
      AcApI18n.t('jig.block.keywords.no.local')
    )
    prompt.keywords.default = defaultYes ? yes : no
    const result = await AcApDocManager.instance.editor.getKeywords(prompt)
    if (result.status === AcEdPromptStatus.None) return defaultYes
    if (
      result.status !== AcEdPromptStatus.OK &&
      result.status !== AcEdPromptStatus.Keyword
    ) {
      return undefined
    }
    const value = (result.stringResult ?? '').toLowerCase()
    if (value === 'yes' || value === 'y') return true
    if (value === 'no' || value === 'n') return false
    return defaultYes
  }
}
