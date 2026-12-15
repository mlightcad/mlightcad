import { AcApDocManager } from '@mlightcad/cad-simple-viewer'
import {
  AcDbDatabase,
  acdbHostApplicationServices,
  AcDbObjectId,
  AcDbSystemVariables,
  AcDbSysVarManager
} from '@mlightcad/data-model'
import { reactive } from 'vue'

export interface LayoutInfo {
  name: string
  tabOrder: number
  blockTableRecordId: AcDbObjectId
  isActive: boolean
}

export function useLayouts(editor: AcApDocManager) {
  const reactiveLayouts = reactive<LayoutInfo[]>([])
  const doc = editor.curDocument

  const reset = (doc: AcDbDatabase) => {
    const layouts = doc.objects.layout.newIterator()
    reactiveLayouts.length = 0
    // Deduplicate by block-table-record id: the layout dictionary can briefly
    // hold alias keys for the same layout object (wrong code-page entry names
    // from DWG NOD import). Tabs should show one entry per space.
    const seenBtrIds = new Set<AcDbObjectId>()
    for (const layout of layouts) {
      const btrId = layout.blockTableRecordId
      if (!btrId || seenBtrIds.has(btrId)) continue
      seenBtrIds.add(btrId)
      reactiveLayouts.push({
        name: layout.layoutName,
        tabOrder: layout.tabOrder,
        blockTableRecordId: btrId,
        isActive: btrId == doc.currentSpaceId
      })
    }
    reactiveLayouts.sort((a, b) => a.tabOrder - b.tabOrder)
  }
  reset(doc.database)

  editor.events.documentActivated.addEventListener(args => {
    reactiveLayouts.length = 0
    reset(args.doc.database)
  })

  const syncActiveFromBtrId = (activeBtrId: AcDbObjectId) => {
    reactiveLayouts.forEach(layout => {
      layout.isActive = layout.blockTableRecordId === activeBtrId
    })
  }

  acdbHostApplicationServices().layoutManager.events.layoutSwitched.addEventListener(
    args => {
      // Prefer BTR id over layout name: open-time `$TILEMODE` sync can leave
      // Model and a sheet both briefly looking "selected" if only names are
      // compared after a dictionary alias rename.
      syncActiveFromBtrId(args.layout.blockTableRecordId)
    }
  )

  // SETVAR CTAB updates currentSpaceId before layoutSwitched is bridged;
  // keep tabs correct even if the bridge is delayed or skipped.
  AcDbSysVarManager.instance().events.sysVarChanged.addEventListener(args => {
    if (args.name.toUpperCase() !== AcDbSystemVariables.CTAB) return
    const db = args.database
    if (!db) return
    syncActiveFromBtrId(db.currentSpaceId)
  })

  return reactiveLayouts
}
