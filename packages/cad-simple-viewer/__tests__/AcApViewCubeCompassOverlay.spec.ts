/**
 * @jest-environment jsdom
 */
import {
  AcApViewCubeCompassOverlay,
  acapViewCubeRightChromeInset
} from '../src/view/AcApViewCubeCompassOverlay'

function mockRect(
  el: Element,
  rect: { left: number; top: number; width: number; height: number }
) {
  jest.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => ({})
  })
}

describe('ViewCube right chrome inset', () => {
  afterEach(() => {
    jest.restoreAllMocks()
    document.body.replaceChildren()
  })

  it('measures the overlap of a visible right toolbar', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    mockRect(container, { left: 0, top: 0, width: 800, height: 600 })

    const toolbar = document.createElement('div')
    toolbar.className = 'ml-ex-ui-toolbar is-right'
    document.body.appendChild(toolbar)
    mockRect(toolbar, { left: 742, top: 120, width: 46, height: 320 })

    expect(acapViewCubeRightChromeInset(container, 800, 12, 138)).toBe(58)
  })

  it('ignores a vertically centered toolbar that misses the widget', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    mockRect(container, { left: 0, top: 0, width: 800, height: 900 })

    const toolbar = document.createElement('div')
    toolbar.className = 'ml-ex-ui-toolbar is-right'
    document.body.appendChild(toolbar)
    mockRect(toolbar, { left: 742, top: 288, width: 46, height: 324 })

    expect(acapViewCubeRightChromeInset(container, 800, 12, 138)).toBe(0)
  })

  it('ignores hidden or non-overlapping toolbars', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    mockRect(container, { left: 0, top: 0, width: 800, height: 600 })

    const hiddenHost = document.createElement('div')
    hiddenHost.hidden = true
    const hiddenBar = document.createElement('div')
    hiddenBar.className = 'ml-ex-ui-toolbar is-right'
    hiddenHost.appendChild(hiddenBar)
    document.body.appendChild(hiddenHost)
    mockRect(hiddenBar, { left: 742, top: 120, width: 46, height: 320 })

    const leftBar = document.createElement('div')
    leftBar.className = 'ml-ex-ui-toolbar is-left'
    document.body.appendChild(leftBar)
    mockRect(leftBar, { left: 12, top: 120, width: 46, height: 320 })

    expect(acapViewCubeRightChromeInset(container, 800, 12, 138)).toBe(0)
  })

  it('shifts the widget left of a right toolbar', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    mockRect(container, { left: 0, top: 0, width: 800, height: 600 })

    const overlay = new AcApViewCubeCompassOverlay(container)
    overlay.update(
      true,
      {
        directionFromTarget: { x: 0, y: 0, z: 1 },
        up: { x: 0, y: 1, z: 0 }
      },
      0,
      800
    )
    expect(overlay.element.style.left).toBe('668px')

    const toolbar = document.createElement('div')
    toolbar.className = 'ml-ex-ui-toolbar is-right'
    document.body.appendChild(toolbar)
    mockRect(toolbar, { left: 742, top: 120, width: 46, height: 320 })

    overlay.update(
      true,
      {
        directionFromTarget: { x: 0, y: 0, z: 1 },
        up: { x: 0, y: 1, z: 0 }
      },
      0,
      800
    )
    expect(overlay.element.style.left).toBe('610px')

    mockRect(toolbar, { left: 742, top: 400, width: 46, height: 120 })
    overlay.update(
      true,
      {
        directionFromTarget: { x: 0, y: 0, z: 1 },
        up: { x: 0, y: 1, z: 0 }
      },
      0,
      800
    )
    expect(overlay.element.style.left).toBe('668px')
    overlay.dispose()
  })
})
