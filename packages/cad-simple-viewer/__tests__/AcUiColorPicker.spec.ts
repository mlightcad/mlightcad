/** @jest-environment jsdom */

jest.mock('../src/ui/toolbar/index.js', () => ({
  acuiEnsureToolbarStyles: jest.fn(),
  acuiRemoveToolbarStylesIfUnused: jest.fn()
}))

import { TextDecoder, TextEncoder } from 'util'

Object.assign(globalThis, { TextDecoder, TextEncoder })

import { AcUiI18n } from '../src/i18n/AcUiI18n'
import { AcUiColorPicker } from '../src/ui/AcUiColorPicker'

describe('AcUiColorPicker', () => {
  afterEach(() => {
    document.body.replaceChildren()
    document.getElementById('ml-ex-ui-styles')?.remove()
    document.getElementById('ml-aci-palette-styles')?.remove()
    document.querySelectorAll('.ml-aci-loupe').forEach(el => el.remove())
  })

  it('keeps a fixed dialog width when the selected RGB digit count changes', () => {
    const picker = new AcUiColorPicker(new AcUiI18n(), document.body)
    void picker.open()

    const dialog = document.querySelector(
      '.ml-ex-ui-color-dialog'
    ) as HTMLElement
    expect(dialog).toBeTruthy()

    const css = document.getElementById('ml-ex-ui-styles')?.textContent ?? ''
    expect(css).toMatch(/\.ml-ex-ui-color-dialog \{[\s\S]*?width:\s*440px;/)
    expect(css).not.toMatch(
      /\.ml-ex-ui-color-dialog \{[\s\S]*?width:\s*fit-content;/
    )

    const rgb = dialog.querySelector('.ml-aci-info-right') as HTMLElement
    const seen = new Set<string>()
    for (const aci of [7, 1, 18, 250]) {
      const cell = dialog.querySelector(
        `.ml-aci-cell[data-aci="${aci}"]`
      ) as HTMLButtonElement
      cell.click()
      seen.add(rgb.textContent ?? '')
    }
    expect([...seen]).toEqual(
      expect.arrayContaining(['RGB: 255, 255, 255', 'RGB: 255, 0, 0'])
    )
    expect(seen.size).toBeGreaterThan(1)

    const cancel = [...dialog.querySelectorAll('button')].find(
      b => b.textContent === 'Cancel'
    )
    expect(cancel).toBeTruthy()
    cancel?.click()
  })
})
