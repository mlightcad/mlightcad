/**
 * Normalizes a CAD Flow tool result into a value the AI SDK can re-send.
 *
 * The SDK re-validates the whole transcript as `ModelMessage[]` at the start
 * of every turn (`standardizePrompt`). Tool results are stored as
 * `{ type: 'json', value }` where `value` must be a JSON value; a nested
 * `undefined` (but not a top-level one) fails that check and surfaces as
 * "Invalid prompt: The messages must be a ModelMessage[]" on the first
 * follow-up after the tool ran. A JSON round-trip drops those keys.
 */
export function jsonToolValue(value: unknown): unknown {
  if (value === undefined) return null
  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    return String(value)
  }
}

/** Shared `tool.toModelOutput` for every `flow_*` tool and the script tool. */
export function jsonToolModelOutput(output: unknown) {
  return { type: 'json' as const, value: jsonToolValue(output) as never }
}
