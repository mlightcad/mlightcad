import type { AcApContext } from '../app/AcApContext.js'
import {
  AcEdCommand,
  AcEdCorsorType,
  AcEdOpenMode,
  AcEdPromptKeywordOptions
} from '../editor/index.js'
import { AcApI18n } from '../i18n/AcApI18n.js'
import type { AcTrView2d } from '../view/AcTrView2d.js'

/**
 * 3DORBIT — interactive constrained 3D orbit (AutoCAD-compatible).
 *
 * Activates a modal session: left-drag rotates about the target with the
 * camera constrained to world Z (no roll). Enter or Esc exits and keeps the
 * tilted view. Does not toggle sticky free-orbit mode.
 *
 * @see https://help.autodesk.com/view/ACD/2024/ENU/?guid=GUID-85CE824C-0AF4-4890-8487-ADBC92BF08F1
 */
export class AcAp3DOrbitCmd extends AcEdCommand {
  constructor() {
    super()
    this.mode = AcEdOpenMode.Read
  }

  async execute(context: AcApContext) {
    const { AcApDocManager } = await import('../app/AcApDocManager.js')
    const view = context.view as AcTrView2d
    const editor = AcApDocManager.instance.editor

    if (!view.canOrbit) {
      editor.showMessage(AcApI18n.t('jig.3dorbit.notAvailable'), 'warning')
      return
    }
    // Nested invoke (script / alias) must not stack another prompt session.
    if (view.isOrbitCommandSession || !view.beginOrbitCommandSession()) {
      return
    }

    editor.setCursor(AcEdCorsorType.Orbit)
    try {
      const prompt = new AcEdPromptKeywordOptions(
        AcApI18n.t('jig.3dorbit.exitPrompt')
      )
      prompt.allowNone = true
      await editor.getKeywords(prompt)
    } finally {
      view.endOrbitCommandSession()
      editor.restoreCursor()
    }
  }
}
