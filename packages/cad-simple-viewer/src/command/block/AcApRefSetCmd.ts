// Leaf imports: avoid app/command barrel cycle with AcApDocManager.registerCommands.
import type { AcApContext } from '../../app/AcApContext.js'
import { AcApDocManager } from '../../app/AcApDocManager.js'
import { AcEdCommand } from '../../editor/command/AcEdCommand.js'
import { AcEdPromptKeywordOptions } from '../../editor/input/prompt/AcEdPromptKeywordOptions.js'
import { AcEdPromptSelectionOptions } from '../../editor/input/prompt/AcEdPromptSelectionOptions.js'
import { AcEdPromptStatus } from '../../editor/input/prompt/AcEdPromptStatus.js'
import { AcEdOpenMode } from '../../editor/view/AcEdOpenMode.js'
import { AcApI18n } from '../../i18n/index.js'
import { acapRefEditSession } from './AcApRefEditSession.js'

/**
 * Formats `jig.refset.<key>` and substitutes `{count}` placeholders.
 */
function refsetT(
  key: string,
  vars: Record<string, string | number> = {}
): string {
  let text = AcApI18n.t(`jig.refset.${key}`)
  for (const [name, value] of Object.entries(vars)) {
    text = text.split(`{${name}}`).join(String(value))
  }
  return text
}

type RefSetAction = 'Add' | 'Remove'

/**
 * REFSET — add objects to or remove objects from the REFEDIT working set.
 *
 * @see https://help.autodesk.com/cloudhelp/2027/ENU/AutoCAD-Core/files/GUID-614EA74D-1275-49F2-81B1-EFD152FAAFAC.htm
 */
export class AcApRefSetCmd extends AcEdCommand {
  private readonly forcedAction?: RefSetAction

  /**
   * @param forcedAction - When set (ribbon Add/Remove), skips the keyword
   *   prompt and goes straight to object selection.
   */
  constructor(forcedAction?: RefSetAction) {
    super()
    this.mode = AcEdOpenMode.Write
    this.forcedAction = forcedAction
  }

  async execute(_context: AcApContext) {
    const editor = AcApDocManager.instance.editor
    if (!acapRefEditSession.isActive) {
      editor.showMessage(refsetT('notActive'), 'warning')
      return
    }

    const action = this.forcedAction ?? (await this.promptAction())
    if (!action) return

    const opt = new AcEdPromptSelectionOptions(
      action === 'Add' ? refsetT('selectAdd') : refsetT('selectRemove')
    )
    const result = await AcApDocManager.instance.editor.getSelection(opt)
    if (
      result.status !== AcEdPromptStatus.OK ||
      !result.value ||
      result.value.count === 0
    ) {
      return
    }

    const ids = result.value.ids
    if (action === 'Add') {
      const added = acapRefEditSession.addToWorkingSet(ids)
      editor.showMessage(refsetT('added', { count: added }), 'success')
      return
    }

    const removed = acapRefEditSession.removeFromWorkingSet(ids)
    editor.showMessage(refsetT('removed', { count: removed }), 'success')
  }

  private async promptAction(): Promise<RefSetAction | undefined> {
    const opt = new AcEdPromptKeywordOptions(refsetT('prompt'))
    opt.allowNone = true
    const byGlobal = new Map<string, RefSetAction>()
    for (const key of ['add', 'remove'] as const) {
      const global = AcApI18n.t(`jig.refset.keywords.${key}.global`)
      opt.keywords.add(
        AcApI18n.t(`jig.refset.keywords.${key}.display`),
        global,
        AcApI18n.t(`jig.refset.keywords.${key}.local`)
      )
      byGlobal.set(global.toUpperCase(), key === 'add' ? 'Add' : 'Remove')
    }

    const result = await AcApDocManager.instance.editor.getKeywords(opt)
    if (
      result.status === AcEdPromptStatus.Cancel ||
      result.status === AcEdPromptStatus.Error
    ) {
      return undefined
    }
    if (result.status === AcEdPromptStatus.None || !result.stringResult) {
      return 'Add'
    }
    return byGlobal.get(result.stringResult.toUpperCase()) ?? 'Add'
  }
}
