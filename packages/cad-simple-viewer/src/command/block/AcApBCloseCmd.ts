// Leaf imports: avoid app/command barrel cycle with AcApDocManager.registerCommands.
import type { AcApContext } from '../../app/AcApContext.js'
import { AcApDocManager } from '../../app/AcApDocManager.js'
import { AcEdCommand } from '../../editor/command/AcEdCommand.js'
import { AcEdPromptKeywordOptions } from '../../editor/input/prompt/AcEdPromptKeywordOptions.js'
import { AcEdPromptStatus } from '../../editor/input/prompt/AcEdPromptStatus.js'
import { AcEdOpenMode } from '../../editor/view/AcEdOpenMode.js'
import { AcApI18n } from '../../i18n/index.js'
import { acapBlockEditSession } from './AcApBlockEditSession.js'

function bcloseT(
  key: string,
  vars: Record<string, string | number> = {}
): string {
  let text = AcApI18n.t(`jig.bclose.${key}`)
  for (const [name, value] of Object.entries(vars)) {
    text = text.split(`{${name}}`).join(String(value))
  }
  return text
}

type BCloseAction = 'Save' | 'Discard'

/**
 * BCLOSE — leave the Block Editor, optionally saving changes.
 */
export class AcApBCloseCmd extends AcEdCommand {
  private readonly forcedAction?: BCloseAction

  /**
   * @param forcedAction - When set (ribbon Close with save/discard helpers),
   *   skips the keyword prompt.
   */
  constructor(forcedAction?: BCloseAction) {
    super()
    this.mode = AcEdOpenMode.Write
    this.forcedAction = forcedAction
  }

  async execute(context: AcApContext) {
    const editor = AcApDocManager.instance.editor
    const session = acapBlockEditSession.session
    if (!session) {
      editor.showMessage(bcloseT('notActive'), 'warning')
      return
    }

    const blockName = session.blockName
    let action = this.forcedAction
    if (!action) {
      if (!session.dirty) {
        acapBlockEditSession.closeClean(context)
        editor.showMessage(bcloseT('closed', { name: blockName }), 'success')
        return
      }
      const prompted = await this.promptAction()
      if (!prompted) return
      action = prompted
    }

    if (action === 'Save') {
      const result = acapBlockEditSession.closeSave(context)
      if (!result.ok) {
        editor.showMessage(bcloseT(`error.${result.reason}`), 'warning')
        return
      }
      editor.showMessage(bcloseT('saved', { name: blockName }), 'success')
      return
    }

    acapBlockEditSession.discard(context)
    editor.showMessage(bcloseT('discarded', { name: blockName }), 'success')
  }

  private async promptAction(): Promise<BCloseAction | undefined> {
    const opt = new AcEdPromptKeywordOptions(bcloseT('prompt'))
    opt.allowNone = true
    const byGlobal = new Map<string, BCloseAction>()
    for (const key of ['save', 'discard'] as const) {
      const global = AcApI18n.t(`jig.bclose.keywords.${key}.global`)
      opt.keywords.add(
        AcApI18n.t(`jig.bclose.keywords.${key}.display`),
        global,
        AcApI18n.t(`jig.bclose.keywords.${key}.local`)
      )
      byGlobal.set(
        global.toUpperCase(),
        key === 'save' ? 'Save' : 'Discard'
      )
    }
    const result = await AcApDocManager.instance.editor.getKeywords(opt)
    if (result.status === AcEdPromptStatus.None) return 'Save'
    if (
      result.status !== AcEdPromptStatus.OK &&
      result.status !== AcEdPromptStatus.Keyword
    ) {
      return undefined
    }
    const value = (result.stringResult ?? '').toUpperCase()
    return byGlobal.get(value) ?? 'Save'
  }
}
