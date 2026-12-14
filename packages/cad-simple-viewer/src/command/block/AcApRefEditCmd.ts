import {
  AcDbAttributeDefinition,
  AcDbBlockReference,
  AcDbMInsertBlock
} from '@mlightcad/data-model'

// Leaf imports: avoid app/command barrel cycle with AcApDocManager.registerCommands.
import type { AcApContext } from '../../app/AcApContext.js'
import { AcApDocManager } from '../../app/AcApDocManager.js'
import { AcEdCommand } from '../../editor/command/AcEdCommand.js'
import { AcEdPromptKeywordOptions } from '../../editor/input/prompt/AcEdPromptKeywordOptions.js'
import { AcEdPromptSelectionOptions } from '../../editor/input/prompt/AcEdPromptSelectionOptions.js'
import { AcEdPromptStatus } from '../../editor/input/prompt/AcEdPromptStatus.js'
import { AcEdOpenMode } from '../../editor/view/AcEdOpenMode.js'
import { AcApI18n } from '../../i18n/index.js'
import {
  acapBuildRefEditNestingCandidates,
  acapCanRefEditBlock,
  type AcApRefEditNestingCandidate,
  type AcApRefEditSelectionMethod,
  acapRefEditSession
} from './AcApRefEditSession.js'

/**
 * Formats `jig.refedit.<key>` and substitutes `{name}` placeholders.
 */
function refeditT(
  key: string,
  vars: Record<string, string | number> = {}
): string {
  let text = AcApI18n.t(`jig.refedit.${key}`)
  for (const [name, value] of Object.entries(vars)) {
    text = text.split(`{${name}}`).join(String(value))
  }
  return text
}

/**
 * REFEDIT / -REFEDIT — edit a block definition in place within the current
 * drawing (AutoCAD-compatible prompts).
 *
 * Xref write-back is not supported; only local named block definitions can be
 * edited. Companion commands: {@link AcApRefSetCmd}, {@link AcApRefCloseCmd}.
 *
 * @see https://help.autodesk.com/view/ACD/2024/ENU/?guid=GUID-C2F74110-2DA4-46DA-99EB-E89CF32D30B9
 * @see https://help.autodesk.com/view/ACD/2024/ENU/?guid=GUID-2DF3CF4E-63AC-45DF-8E8E-E6912215EEFF
 */
export class AcApRefEditCmd extends AcEdCommand {
  constructor() {
    super()
    this.mode = AcEdOpenMode.Write
  }

  async execute(context: AcApContext) {
    const editor = AcApDocManager.instance.editor

    if (acapRefEditSession.isActive) {
      editor.showMessage(refeditT('alreadyActive'), 'warning')
      return
    }

    const insert = await this.pickReference(context)
    if (!insert) return

    if (insert instanceof AcDbMInsertBlock) {
      editor.showMessage(refeditT('minsert'), 'warning')
      return
    }

    const candidates = acapBuildRefEditNestingCandidates(insert)
    if (candidates.length === 0) {
      editor.showMessage(refeditT('noBlockReference'), 'warning')
      return
    }

    const selected = await this.promptNestingLevel(context, candidates)
    if (!selected) return

    const can = acapCanRefEditBlock(context.doc.database, selected.blockName)
    if (!can.ok) {
      if (can.reason === 'xref') {
        editor.showMessage(
          refeditT('xrefUnsupported', { name: selected.blockName }),
          'warning'
        )
      } else if (can.reason === 'reserved') {
        editor.showMessage(
          refeditT('reserved', { name: selected.blockName }),
          'warning'
        )
      } else {
        editor.showMessage(
          refeditT('missing', { name: selected.blockName }),
          'warning'
        )
      }
      return
    }

    const record = context.doc.database.tables.blockTable.getAt(
      selected.blockName
    )
    const hasAttdefs =
      record != null &&
      [...record.newIterator()].some(e => e instanceof AcDbAttributeDefinition)

    let displayAttributeDefinitions = false
    if (hasAttdefs) {
      const answer = await this.promptYesNo(refeditT('displayAttdef'), false)
      if (answer === undefined) return
      displayAttributeDefinitions = answer
    }

    const selectionMethod = await this.promptSelectionMethod()
    if (!selectionMethod) return

    const started = acapRefEditSession.enter(context, {
      rootInsert: insert,
      blockName: selected.blockName,
      toWcs: selected.toWcs,
      selectionMethod,
      displayAttributeDefinitions
    })
    if (!started) {
      editor.showMessage(refeditT('enterFailed'), 'warning')
      return
    }

    editor.showMessage(
      refeditT('started', { name: selected.blockName }),
      'success'
    )

    if (selectionMethod === 'Nested') {
      await this.promptNestedWorkingSet(context)
    }
  }

  private async pickReference(
    context: AcApContext
  ): Promise<AcDbBlockReference | undefined> {
    const selectionSet = context.view.selectionSet
    let ids = selectionSet.count > 0 ? selectionSet.ids.slice() : undefined

    if (!ids?.length) {
      const opt = new AcEdPromptSelectionOptions(
        AcApI18n.sysCmdPrompt('refedit')
      )
      const result = await AcApDocManager.instance.editor.getSelection(opt)
      if (
        result.status !== AcEdPromptStatus.OK ||
        !result.value ||
        result.value.count === 0
      ) {
        return undefined
      }
      ids = result.value.ids
    }

    for (const id of ids) {
      const entity = context.doc.database.tables.blockTable.getEntityById(id)
      if (entity instanceof AcDbBlockReference) {
        return entity
      }
    }

    AcApDocManager.instance.editor.showMessage(
      refeditT('noBlockReference'),
      'warning'
    )
    return undefined
  }

  private async promptNestingLevel(
    context: AcApContext,
    candidates: AcApRefEditNestingCandidate[]
  ): Promise<AcApRefEditNestingCandidate | undefined> {
    let index = 0
    this.highlightCandidate(context, candidates[index])

    while (true) {
      const opt = new AcEdPromptKeywordOptions(refeditT('nestingLevel'))
      opt.allowNone = true
      const byGlobal = new Map<string, 'OK' | 'Next'>()
      for (const key of ['ok', 'next'] as const) {
        const global = AcApI18n.t(`jig.refedit.keywords.${key}.global`)
        opt.keywords.add(
          AcApI18n.t(`jig.refedit.keywords.${key}.display`),
          global,
          AcApI18n.t(`jig.refedit.keywords.${key}.local`)
        )
        byGlobal.set(global.toUpperCase(), key === 'ok' ? 'OK' : 'Next')
      }

      const result = await AcApDocManager.instance.editor.getKeywords(opt)
      if (
        result.status === AcEdPromptStatus.Cancel ||
        result.status === AcEdPromptStatus.Error
      ) {
        context.view.selectionSet.clear()
        return undefined
      }

      const raw =
        result.status === AcEdPromptStatus.None || !result.stringResult
          ? 'OK'
          : result.stringResult
      const action = byGlobal.get(raw.toUpperCase()) ?? 'OK'

      if (action === 'OK') {
        context.view.selectionSet.clear()
        return candidates[index]
      }

      index = (index + 1) % candidates.length
      this.highlightCandidate(context, candidates[index])
      AcApDocManager.instance.editor.showMessage(
        refeditT('nestingCurrent', { name: candidates[index].displayName }),
        'info'
      )
    }
  }

  private highlightCandidate(
    context: AcApContext,
    _candidate: AcApRefEditNestingCandidate
  ) {
    // Nested levels share the same layout INSERT; highlight the root pick.
    const sessionPick = context.view.selectionSet
    // Selection already holds the picked INSERT from pickReference / prior Next.
    void sessionPick
  }

  private async promptSelectionMethod(): Promise<
    AcApRefEditSelectionMethod | undefined
  > {
    const opt = new AcEdPromptKeywordOptions(refeditT('selectionMethod'))
    opt.allowNone = true
    const byGlobal = new Map<string, AcApRefEditSelectionMethod>()
    for (const key of ['all', 'nested'] as const) {
      const global = AcApI18n.t(`jig.refedit.keywords.${key}.global`)
      opt.keywords.add(
        AcApI18n.t(`jig.refedit.keywords.${key}.display`),
        global,
        AcApI18n.t(`jig.refedit.keywords.${key}.local`)
      )
      byGlobal.set(
        global.toUpperCase(),
        key === 'all' ? 'All' : 'Nested'
      )
    }

    const result = await AcApDocManager.instance.editor.getKeywords(opt)
    if (
      result.status === AcEdPromptStatus.Cancel ||
      result.status === AcEdPromptStatus.Error
    ) {
      return undefined
    }
    if (result.status === AcEdPromptStatus.None || !result.stringResult) {
      return 'All'
    }
    return byGlobal.get(result.stringResult.toUpperCase()) ?? 'All'
  }

  private async promptYesNo(
    message: string,
    defaultYes: boolean
  ): Promise<boolean | undefined> {
    const opt = new AcEdPromptKeywordOptions(message)
    opt.allowNone = true
    const byGlobal = new Map<string, boolean>()
    for (const key of ['yes', 'no'] as const) {
      const global = AcApI18n.t(`jig.refedit.keywords.${key}.global`)
      opt.keywords.add(
        AcApI18n.t(`jig.refedit.keywords.${key}.display`),
        global,
        AcApI18n.t(`jig.refedit.keywords.${key}.local`)
      )
      byGlobal.set(global.toUpperCase(), key === 'yes')
    }

    const result = await AcApDocManager.instance.editor.getKeywords(opt)
    if (
      result.status === AcEdPromptStatus.Cancel ||
      result.status === AcEdPromptStatus.Error
    ) {
      return undefined
    }
    if (result.status === AcEdPromptStatus.None || !result.stringResult) {
      return defaultYes
    }
    return byGlobal.get(result.stringResult.toUpperCase()) ?? defaultYes
  }

  private async promptNestedWorkingSet(context: AcApContext) {
    const session = acapRefEditSession.session
    if (!session) return

    const opt = new AcEdPromptSelectionOptions(refeditT('selectNested'))
    const result = await AcApDocManager.instance.editor.getSelection(opt)
    if (
      result.status !== AcEdPromptStatus.OK ||
      !result.value ||
      result.value.count === 0
    ) {
      // No selection → keep all (safer than aborting the session).
      return
    }

    const ids = result.value.ids.filter(id => session.extractedIds.has(id))
    if (ids.length === 0) {
      AcApDocManager.instance.editor.showMessage(
        refeditT('nestedNone'),
        'warning'
      )
      return
    }
    acapRefEditSession.applyNestedSelection(context, ids)
  }
}
