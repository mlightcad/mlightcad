import type {
  CadNewDrawingOptions,
  CadNewDrawingResult
} from '@mlightcad/cad-script-core'
import { CadSessionOpenMode } from '@mlightcad/cad-script-core'
import { AcApDocManager, AcEdOpenMode } from '@mlightcad/cad-simple-viewer'
import { AcDbDatabase } from '@mlightcad/data-model'

/**
 * Serializes a blank `AcDbDatabase` as DXF bytes for `openDocument`.
 *
 * `newDocument()` fetches `templates/acadiso.dxf` from the viewer's base URL,
 * which is a CDN by default. Keeping this offline path means document
 * creation never depends on the network — the same reason `cad-mcp-server`'s
 * runner and cad-flow's generation canvas cannot rely on the template alone.
 */
function blankDxfBuffer(): ArrayBuffer {
  const raw = new AcDbDatabase().dxfOut(undefined, 6)
  const bytes = typeof raw === 'string' ? new TextEncoder().encode(raw) : raw
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  return buffer
}

/**
 * Viewer implementation of {@link CadSession.newDrawing}: replaces the active
 * document with a fresh writable one, so subsequent `execute_cad_script` calls
 * can edit it and the renderer shows entities as they are appended.
 *
 * Prefers `AcApDocManager.newDocument()` (the ISO template used by QNEW). When
 * the template cannot be loaded — offline or CDN unreachable — it opens an
 * in-memory blank DXF instead. Without a viewer instance the call is rejected,
 * since there is no document manager to open the drawing in.
 *
 * @param options - Title hint and template preference.
 * @returns Title of the newly active document.
 */
export async function acapNewDrawing(
  options: CadNewDrawingOptions = {}
): Promise<CadNewDrawingResult> {
  const manager = AcApDocManager.instance
  if (!manager) throw new Error('The viewer is not available')

  if (options.template !== false) {
    try {
      const created = await manager.newDocument({ mode: AcEdOpenMode.Write })
      const doc = manager.curDocument
      if (created && doc?.openMode === CadSessionOpenMode.Write) {
        return { title: doc.docTitle || doc.fileName || 'Untitled' }
      }
    } catch {
      // Template loading is optional; continue with the offline blank DXF.
    }
  }

  const title = options.title?.trim() || 'Untitled.dxf'
  const opened = await manager.openDocument(title, blankDxfBuffer(), {
    mode: AcEdOpenMode.Write
  })
  const doc = manager.curDocument
  if (!opened || !doc || doc.openMode !== CadSessionOpenMode.Write) {
    throw new Error('Failed to create a blank drawing')
  }
  return { title: doc.docTitle || doc.fileName || title }
}
