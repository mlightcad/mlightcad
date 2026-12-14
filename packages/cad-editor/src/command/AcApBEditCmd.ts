import {
  AcApContext,
  AcEdCommand,
  AcEdOpenMode
} from '@mlightcad/cad-simple-viewer'
import { nextTick } from 'vue'

import { useDialogManager } from '../composable'

/**
 * `BEDIT` — opens the Edit Block Definition dialog (AutoCAD BEDIT).
 */
export class AcApBEditCmd extends AcEdCommand {
  constructor() {
    super()
    this.mode = AcEdOpenMode.Write
  }

  async execute(_context: AcApContext) {
    const { toggleDialog, getDialogByName } = useDialogManager()

    if (getDialogByName('EditBlockDefinitionDlg')?.visible) {
      toggleDialog('EditBlockDefinitionDlg', false)
      await nextTick()
    }
    toggleDialog('EditBlockDefinitionDlg', true)
  }
}
