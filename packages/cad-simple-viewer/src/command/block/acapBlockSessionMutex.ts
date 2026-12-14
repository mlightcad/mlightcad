/**
 * Lightweight mutual-exclusion flags for Block Editor vs in-place REFEDIT.
 *
 * Kept in a tiny module so {@link AcApBlockEditSession} and
 * {@link AcApRefEditSession} can share state without a circular import.
 */

let blockEditActive = false
let refEditActive = false

/** True when a BEDIT session is open. */
export function acapIsBlockEditSessionActive(): boolean {
  return blockEditActive
}

/** True when a REFEDIT session is open. */
export function acapIsRefEditSessionActive(): boolean {
  return refEditActive
}

/** Called by the Block Editor session manager when enter/leave. */
export function acapSetBlockEditSessionActive(active: boolean) {
  blockEditActive = active
}

/** Called by the REFEDIT session manager when enter/leave. */
export function acapSetRefEditSessionActive(active: boolean) {
  refEditActive = active
}
