import { normalizeLineWidthDisplay } from '../src/composable/useSystemVars'

describe('normalizeLineWidthDisplay', () => {
  it('maps drawing boolean LWDISPLAY to status-bar on/off', () => {
    expect(normalizeLineWidthDisplay(true)).toBe(1)
    expect(normalizeLineWidthDisplay(false)).toBe(0)
  })

  it('maps numeric and string LWDISPLAY values', () => {
    expect(normalizeLineWidthDisplay(1)).toBe(1)
    expect(normalizeLineWidthDisplay(0)).toBe(0)
    expect(normalizeLineWidthDisplay('true')).toBe(1)
    expect(normalizeLineWidthDisplay('false')).toBe(0)
    expect(normalizeLineWidthDisplay('on')).toBe(1)
    expect(normalizeLineWidthDisplay('off')).toBe(0)
  })

  it('defaults unset or unparseable values to off', () => {
    expect(normalizeLineWidthDisplay(undefined)).toBe(0)
    expect(normalizeLineWidthDisplay(null)).toBe(0)
    expect(normalizeLineWidthDisplay('')).toBe(0)
    expect(normalizeLineWidthDisplay('maybe')).toBe(0)
  })
})
