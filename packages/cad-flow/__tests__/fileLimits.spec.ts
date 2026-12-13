import { capAttachments, FLOW_MAX_ATTACHMENTS } from '../src/core/fileLimits'

describe('cad-flow attachment cap', () => {
  test('accepts a batch that fits under the cap', () => {
    const picked = Array.from({ length: 3 }, (_, i) => `file-${i}`)
    expect(capAttachments(0, picked)).toEqual({ accepted: picked, skipped: 0 })
  })

  test('trims a batch that would exceed the cap and counts the overflow', () => {
    const picked = Array.from(
      { length: FLOW_MAX_ATTACHMENTS + 3 },
      (_, i) => `file-${i}`
    )
    const result = capAttachments(0, picked)
    expect(result.accepted).toHaveLength(FLOW_MAX_ATTACHMENTS)
    expect(result.skipped).toBe(3)
  })

  test('accounts for files already attached', () => {
    const picked = Array.from({ length: 5 }, (_, i) => `file-${i}`)
    const result = capAttachments(FLOW_MAX_ATTACHMENTS - 2, picked)
    expect(result.accepted).toHaveLength(2)
    expect(result.skipped).toBe(3)
  })

  test('accepts nothing once the cap is reached', () => {
    const result = capAttachments(FLOW_MAX_ATTACHMENTS, ['a', 'b'])
    expect(result).toEqual({ accepted: [], skipped: 2 })
  })
})
