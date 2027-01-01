import {
  AcDbBlockTableRecord,
  AcDbBlockTableRecordFlag
} from '@mlightcad/data-model'

// Leaf imports: avoid app/command barrel cycle with AcApDocManager.registerCommands.
import type { AcApContext } from '../../app/AcApContext.js'
import { AcApDocManager } from '../../app/AcApDocManager.js'
import { AcEdCommand } from '../../editor/command/AcEdCommand.js'
import { AcEdPromptStatus } from '../../editor/input/prompt/AcEdPromptStatus.js'
import { AcEdPromptStringOptions } from '../../editor/input/prompt/AcEdPromptStringOptions.js'
import { AcEdOpenMode } from '../../editor/view/AcEdOpenMode.js'
import { AcApI18n } from '../../i18n/index.js'
import {
  acapBlockEditSession,
  acapCanBlockEdit,
  acapGetPreselectedBlockName,
  acapListEditableBlockNames
} from './AcApBlockEditSession.js'

/**
 * Formats `jig.bedit.<key>` and substitutes `{name}` placeholders.
 */
function beditT(
  key: string,
  vars: Record<string, string | number> = {}
): string {
  let text = AcApI18n.t(`jig.bedit.${key}`)
  for (const [name, value] of Object.entries(vars)) {
    text = text.split(`{${name}}`).join(String(value))
  }
  return text
}

/**
 * `-BEDIT` — open a block definition in the Block Editor (command-line).
 *
 * A block reference selected beforehand is opened directly; otherwise the
 * block name is prompted for.
 *
 * @see https://help.autodesk.com/view/ACD/2024/ENU/?guid=GUID-D57D4195-72FC-4FA5-B9F4-E021291D808C
 */
export class AcApDashBEditCmd extends AcEdCommand {
  constructor() {
    super()
    this.mode = AcEdOpenMode.Write
  }

  async execute(context: AcApContext) {
    const editor = AcApDocManager.instance.editor
    // Consume the queued name up front so it cannot leak into a later -BEDIT.
    const queuedName = acapBlockEditSession.getPreferredBlockName()
    if (acapBlockEditSession.isActive) {
      editor.showMessage(beditT('alreadyActive'), 'warning')
      return
    }

    const name =
      acapGetPreselectedBlockName(context) ??
      queuedName ??
      (await this.promptBlockName(context))
    if (!name) return

    const result = acapBlockEditSession.enter(context, { blockName: name })
    if (!result.ok) {
      editor.showMessage(beditT(`error.${result.reason}`, { name }), 'warning')
      return
    }
    editor.showMessage(beditT('opened', { name }), 'success')
  }

  private async promptBlockName(
    context: AcApContext
  ): Promise<string | undefined> {
    const editor = AcApDocManager.instance.editor
    for (;;) {
      const prompt = new AcEdPromptStringOptions(beditT('blockName'))
      prompt.allowSpaces = true
      const result = await editor.getString(prompt)
      if (result.status !== AcEdPromptStatus.OK) return undefined
      const raw = (result.stringResult ?? '').trim()
      if (!raw) return undefined
      if (raw === '?' || raw.toLowerCase() === 'list') {
        this.listBlocks(context)
        continue
      }

      const can = acapCanBlockEdit(context.doc.database, raw)
      if (!can.ok) {
        editor.showMessage(
          beditT(`error.${can.reason}`, { name: raw }),
          'warning'
        )
        continue
      }
      return raw
    }
  }

  private listBlocks(context: AcApContext) {
    const editor = AcApDocManager.instance.editor
    const db = context.doc.database
    const names = acapListEditableBlockNames(db)
    if (names.length === 0) {
      editor.showMessage(beditT('listEmpty'), 'info')
      return
    }
    let xrefs = 0
    let dependent = 0
    let unnamed = 0
    for (const record of db.tables.blockTable.newIterator()) {
      if (
        AcDbBlockTableRecord.isModelSapceName(record.name) ||
        AcDbBlockTableRecord.isPaperSapceName(record.name)
      ) {
        continue
      }
      if (record.isXref) {
        xrefs++
        continue
      }
      if ((record.flags & AcDbBlockTableRecordFlag.Anonymous) !== 0) {
        unnamed++
        continue
      }
      if (
        (record.flags & AcDbBlockTableRecordFlag.ExternallyDependent) !== 0
      ) {
        dependent++
      }
    }
    editor.showMessage(
      beditT('listSummary', {
        user: names.length,
        xrefs,
        dependent,
        unnamed
      }),
      'info'
    )
    for (const name of names) {
      editor.showMessage(name, 'info')
    }
  }
}
