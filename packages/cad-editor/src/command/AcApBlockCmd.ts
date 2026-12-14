import {
  AcApContext,
  AcEdCommand,
  AcEdOpenMode
} from '@mlightcad/cad-simple-viewer'
import { nextTick } from 'vue'

import { useDialogManager } from '../composable'

/**
 * `BLOCK` — opens the Block Definition dialog (AutoCAD BLOCK / BMAKE).
 */
export class AcApBlockCmd extends AcEdCommand {
  constructor() {
    super()
    this.mode = AcEdOpenMode.Write
  }

  async execute(_context: AcApContext) {
    const { toggleDialog, getDialogByName } = useDialogManager()

    if (getDialogByName('BlockDefinitionDlg')?.visible) {
      toggleDialog('BlockDefinitionDlg', false)
      await nextTick()
    }
    toggleDialog('BlockDefinitionDlg', true)
  }
}
