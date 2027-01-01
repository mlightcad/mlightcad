import {
  acapBlockEditSession,
  AcApContext,
  acapGetPreselectedBlockName,
  AcEdCommand,
  AcEdOpenMode
} from '@mlightcad/cad-simple-viewer'
import { nextTick } from 'vue'

import { useDialogManager } from '../composable'

/**
 * `BEDIT` — opens the Edit Block Definition dialog (AutoCAD BEDIT).
 *
 * As in AutoCAD, a block reference selected beforehand does not skip the
 * dialog; its block is highlighted in the list so OK opens it. `-BEDIT` is the
 * variant that opens the selected block directly.
 */
export class AcApBEditCmd extends AcEdCommand {
  constructor() {
    super()
    this.mode = AcEdOpenMode.Write
  }

  async execute(context: AcApContext) {
    const { toggleDialog, getDialogByName } = useDialogManager()

    // Keep a name queued by double-click when the selection yields none.
    const selectedName = acapGetPreselectedBlockName(context)
    if (selectedName) acapBlockEditSession.setPreferredBlockName(selectedName)

    if (getDialogByName('EditBlockDefinitionDlg')?.visible) {
      toggleDialog('EditBlockDefinitionDlg', false)
      await nextTick()
    }
    toggleDialog('EditBlockDefinitionDlg', true)
  }
}
