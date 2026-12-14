// Leaf imports: avoid app/command barrel cycle with AcApDocManager.registerCommands.
import type { AcApContext } from '../../app/AcApContext.js'
import { AcApDocManager } from '../../app/AcApDocManager.js'
import { AcEdCommand } from '../../editor/command/AcEdCommand.js'
import { AcEdOpenMode } from '../../editor/view/AcEdOpenMode.js'
import { AcApI18n } from '../../i18n/index.js'
import { acapBlockEditSession } from './AcApBlockEditSession.js'

function bsaveT(
  key: string,
  vars: Record<string, string | number> = {}
): string {
  let text = AcApI18n.t(`jig.bsave.${key}`)
  for (const [name, value] of Object.entries(vars)) {
    text = text.split(`{${name}}`).join(String(value))
  }
  return text
}

/**
 * BSAVE — save the block definition currently open in the Block Editor.
 *
 * @see https://help.autodesk.com/view/ACD/2024/ENU/?guid=GUID-D57D4195-72FC-4FA5-B9F4-E021291D808C
 */
export class AcApBSaveCmd extends AcEdCommand {
  constructor() {
    super()
    this.mode = AcEdOpenMode.Write
  }

  async execute(context: AcApContext) {
    const editor = AcApDocManager.instance.editor
    const session = acapBlockEditSession.session
    if (!session) {
      editor.showMessage(bsaveT('notActive'), 'warning')
      return
    }

    const result = acapBlockEditSession.save(context)
    if (!result.ok) {
      editor.showMessage(bsaveT(`error.${result.reason}`), 'warning')
      return
    }
    editor.showMessage(bsaveT('saved', { name: session.blockName }), 'success')
  }
}
