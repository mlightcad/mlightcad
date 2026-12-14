// Leaf imports: avoid app/command barrel cycle with AcApDocManager.registerCommands.
import type { AcApContext } from '../../app/AcApContext.js'
import { AcApDocManager } from '../../app/AcApDocManager.js'
import { AcEdCommand } from '../../editor/command/AcEdCommand.js'
import { AcEdPromptStatus } from '../../editor/input/prompt/AcEdPromptStatus.js'
import { AcEdPromptStringOptions } from '../../editor/input/prompt/AcEdPromptStringOptions.js'
import { AcEdOpenMode } from '../../editor/view/AcEdOpenMode.js'
import { AcApI18n } from '../../i18n/index.js'
import { acapBlockEditSession } from './AcApBlockEditSession.js'

function bsaveasT(
  key: string,
  vars: Record<string, string | number> = {}
): string {
  let text = AcApI18n.t(`jig.bsaveas.${key}`)
  for (const [name, value] of Object.entries(vars)) {
    text = text.split(`{${name}}`).join(String(value))
  }
  return text
}

/**
 * BSAVEAS — save a copy of the Block Editor definition under a new name.
 */
export class AcApBSaveAsCmd extends AcEdCommand {
  constructor() {
    super()
    this.mode = AcEdOpenMode.Write
  }

  async execute(context: AcApContext) {
    const editor = AcApDocManager.instance.editor
    if (!acapBlockEditSession.isActive) {
      editor.showMessage(bsaveasT('notActive'), 'warning')
      return
    }

    const prompt = new AcEdPromptStringOptions(bsaveasT('blockName'))
    prompt.allowSpaces = true
    const result = await editor.getString(prompt)
    if (result.status !== AcEdPromptStatus.OK) return
    const name = (result.stringResult ?? '').trim()
    if (!name) return

    const saved = acapBlockEditSession.saveAs(context, name)
    if (!saved.ok) {
      editor.showMessage(
        bsaveasT(`error.${saved.reason}`, { name }),
        'warning'
      )
      return
    }
    editor.showMessage(bsaveasT('saved', { name }), 'success')
  }
}
