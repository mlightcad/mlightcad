/**
 * Bounds for browser-held attachments.
 *
 * Bytes stay in memory for the whole session and every task loops over all
 * files, so the list is capped to keep memory use and the agent's final text
 * answer bounded. The cap is surfaced through the `maxFiles` i18n message.
 */
export const FLOW_MAX_ATTACHMENTS = 20

/**
 * Splits picked files into those that still fit and the overflow count.
 * Pure so the cap can be tested without a DOM or a Vue component.
 */
export function capAttachments<T>(
  existingCount: number,
  picked: readonly T[]
): { accepted: T[]; skipped: number } {
  const remaining = Math.max(0, FLOW_MAX_ATTACHMENTS - existingCount)
  const accepted = picked.slice(0, remaining)
  return { accepted, skipped: picked.length - accepted.length }
}
