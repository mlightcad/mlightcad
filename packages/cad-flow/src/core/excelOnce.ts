import type { FlowExportOutput } from './specialTasks.js'

/**
 * One-shot latch around an Excel download.
 *
 * The CAD Flow tool set is rebuilt for every user turn, so one latch instance
 * covers exactly one turn. Models sometimes call `flow_export_excel` twice
 * while reasoning (or re-run extraction and export again); without this guard
 * each call triggers a browser download and the user ends up with duplicate
 * `.xlsx` files. Later explicit requests still download again because the
 * next turn constructs a fresh latch.
 *
 * Only successful downloads are cached, so a failed layout (e.g.
 * `attribute-value` on a multi-row result) can be retried with the default
 * layout in the same turn.
 *
 * @param download - Performs the real export; its result is cached on success.
 */
export function createExcelExportLatch<Args = void>(
  download: (args: Args) => FlowExportOutput
) {
  let exported: FlowExportOutput | null = null
  // `Args = void` keeps the no-argument form usable; an explicit argument type
  // (the selected layout) makes the first call's choice the one that is cached.
  return (
    ...args: Args extends void ? [] : [Args]
  ): { output: FlowExportOutput; duplicate: boolean } => {
    if (exported) return { output: exported, duplicate: true }
    // Only cache on success so a failed export can be retried in the same turn.
    exported = download(args[0] as Args)
    return { output: exported, duplicate: false }
  }
}
