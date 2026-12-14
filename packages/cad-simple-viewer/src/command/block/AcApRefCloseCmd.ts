// Leaf imports: avoid app/command barrel cycle with AcApDocManager.registerCommands.
import type { AcApContext } from '../../app/AcApContext.js'
import { AcApDocManager } from '../../app/AcApDocManager.js'
import { AcEdCommand } from '../../editor/command/AcEdCommand.js'
import { AcEdPromptKeywordOptions } from '../../editor/input/prompt/AcEdPromptKeywordOptions.js'
import { AcEdPromptStatus } from '../../editor/input/prompt/AcEdPromptStatus.js'
import { AcEdOpenMode } from '../../editor/view/AcEdOpenMode.js'
import { AcApI18n } from '../../i18n/index.js'
import { acapRefEditSession } from './AcApRefEditSession.js'

/**
 * Formats `jig.refclose.<key>` and substitutes `{name}` placeholders.
 */
function refcloseT(
  key: string,
  vars: Record<string, string | number> = {}
): string {
  let text = AcApI18n.t(`jig.refclose.${key}`)
  for (const [name, value] of Object.entries(vars)) {
    text = text.split(`{${name}}`).join(String(value))
  }
  return text
}

type RefCloseAction = 'Save' | 'Discard'

/**
 * REFCLOSE — save back or discard changes made during in-place reference
 * editing (AutoCAD-compatible).
 *
 * @see https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-Core/files/GUID-F75E70EF-31EB-4F69-9FB9-9BBA1EC41EEF.htm
 */
export class AcApRefCloseCmd extends AcEdCommand {
  private readonly forcedAction?: RefCloseAction

  /**
   * @param forcedAction - When set (ribbon Save/Discard), skips the keyword
   *   prompt and performs that action immediately.
   */
  constructor(forcedAction?: RefCloseAction) {
    super()
    this.mode = AcEdOpenMode.Write
    this.forcedAction = forcedAction
  }

  async execute(context: AcApContext) {
    const editor = AcApDocManager.instance.editor
    const session = acapRefEditSession.session
    if (!session) {
      editor.showMessage(refcloseT('notActive'), 'warning')
      return
    }

    const action = this.forcedAction ?? (await this.promptAction())
    if (!action) return

    const blockName = session.blockName
    if (action === 'Save') {
      const result = acapRefEditSession.save(context)
      if (!result.ok) {
        if (result.reason === 'circular') {
          editor.showMessage(
            refcloseT('circularRef', { name: blockName }),
            'warning'
          )
        } else if (result.reason === 'missing') {
          editor.showMessage(
            refcloseT('missing', { name: blockName }),
            'warning'
          )
        } else if (result.reason === 'wrongDatabase') {
          editor.showMessage(refcloseT('wrongDatabase'), 'warning')
        } else {
          editor.showMessage(refcloseT('notActive'), 'warning')
        }
        return
      }
      editor.showMessage(refcloseT('saved', { name: blockName }), 'success')
      return
    }

    acapRefEditSession.discard(context)
    editor.showMessage(refcloseT('discarded', { name: blockName }), 'success')
  }

  private async promptAction(): Promise<RefCloseAction | undefined> {
    const opt = new AcEdPromptKeywordOptions(refcloseT('prompt'))
    opt.allowNone = true
    const byGlobal = new Map<string, RefCloseAction>()
    for (const key of ['save', 'discard'] as const) {
      const global = AcApI18n.t(`jig.refclose.keywords.${key}.global`)
      opt.keywords.add(
        AcApI18n.t(`jig.refclose.keywords.${key}.display`),
        global,
        AcApI18n.t(`jig.refclose.keywords.${key}.local`)
      )
      byGlobal.set(
        global.toUpperCase(),
        key === 'save' ? 'Save' : 'Discard'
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
      return 'Save'
    }
    return byGlobal.get(result.stringResult.toUpperCase()) ?? 'Save'
  }
}
