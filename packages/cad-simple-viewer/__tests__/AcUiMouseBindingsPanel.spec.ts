/**
 * @jest-environment jsdom
 */

import { acapDefaultMouseBindings } from '../src/app/AcApMouseBindings'
import { AcApI18n } from '../src/i18n/AcApI18n'
import enMain from '../src/i18n/en/main'
import zhMain from '../src/i18n/zh/main'
import { AcUiMouseBindingsPanel } from '../src/ui/AcUiMouseBindingsPanel'

describe('AcUiMouseBindingsPanel', () => {
  beforeAll(() => {
    AcApI18n.mergeLocaleMessage('en', { main: enMain })
    AcApI18n.mergeLocaleMessage('zh', { main: zhMain })
  })

  beforeEach(() => {
    AcApI18n.setCurrentLocale('en')
    document.body.replaceChildren()
  })

  afterEach(() => {
    AcApI18n.setCurrentLocale('en')
  })

  it('refreshes labels when the locale changes while mounted', () => {
    const panel = new AcUiMouseBindingsPanel({
      value: acapDefaultMouseBindings(),
      showReset: true
    })
    document.body.append(panel.root)

    expect(
      panel.root.querySelector('.ml-ui-mouse-bindings-action')?.textContent
    ).toBe('Select / pick')
    expect(
      Array.from(panel.root.querySelectorAll('button')).some(
        button => button.textContent === 'Restore built-in defaults'
      )
    ).toBe(true)

    AcApI18n.setCurrentLocale('zh')

    expect(
      panel.root.querySelector('.ml-ui-mouse-bindings-action')?.textContent
    ).toBe('选择 / 指定点')
    expect(
      Array.from(panel.root.querySelectorAll('button')).some(
        button => button.textContent === '恢复内置默认值'
      )
    ).toBe(true)
    expect(panel.root.querySelector('legend')?.textContent).toBe('二维视图')

    panel.dispose()
  })

  it('stops updating after dispose', () => {
    const panel = new AcUiMouseBindingsPanel({
      value: acapDefaultMouseBindings()
    })
    document.body.append(panel.root)
    panel.dispose()

    AcApI18n.setCurrentLocale('zh')

    expect(
      panel.root.querySelector('.ml-ui-mouse-bindings-action')?.textContent
    ).toBe('Select / pick')
  })
})
