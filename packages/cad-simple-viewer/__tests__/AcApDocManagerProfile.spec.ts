jest.mock(
  '@mlightcad/mtext-input-box',
  () => ({
    MTextInputBox: class MockMTextInputBox {}
  }),
  { virtual: true }
)

const mockInitialize = jest.fn()

jest.mock('../src/app/AcApFontLoader', () => ({
  AcApFontLoader: jest.fn().mockImplementation(() => ({
    baseUrl: '',
    load: jest.fn(() => Promise.resolve()),
    fontLoader: {},
    getAvaiableFonts: jest.fn(async () => [])
  }))
}))

jest.mock('@mlightcad/three-renderer', () => ({
  AcTrMTextRenderer: {
    getInstance: jest.fn(() => ({
      initialize: mockInitialize,
      setRenderMode: jest.fn(),
      getRenderMode: jest.fn(() => 'worker'),
      setDefaultFonts: jest.fn(),
      setLazyFontLoading: jest.fn(),
      setAwaitFontsBeforeDraw: jest.fn(),
      setFontUrl: jest.fn(),
      loadFonts: jest.fn(() => Promise.resolve([]))
    })),
    resetInstance: jest.fn()
  }
}))

jest.mock('../src/view', () => ({
  AcTrView2d: jest.fn().mockImplementation((options = {}) => ({
    container: { style: {} },
    canvas: { style: {} },
    backgroundColor: options.background ?? 0x000000,
    backgroundAlpha: options.backgroundAlpha ?? 1,
    editor: {
      clearScriptInputs: jest.fn(),
      enqueueScriptInputs: jest.fn(),
      inputManager: {
        isMobilePromptOpen: false,
        mobileChrome: {
          prepareAccessory: jest.fn(),
          clearAccessory: jest.fn()
        },
        sessionAccessoryHost: {
          host: {},
          type: 'desktop'
        },
        selectionSessionAccessory: null
      }
    },
    renderer: { context: { database: undefined } },
    clear: jest.fn(),
    zoomToFitDrawing: jest.fn(),
    zoomToSmartExtents: jest.fn(),
    getSmartDrawingExtents: jest.fn(async () => undefined),
    zoomTo: jest.fn(),
    ensureLayoutView: jest.fn(),
    bindDrawDatabase: jest.fn(),
    syncDisplaySysVars: jest.fn(),
    captureSessionState: jest.fn(() => ({})),
    restoreSessionState: jest.fn(),
    beginNewSession: jest.fn(() => ({})),
    stopAnimationLoop: jest.fn(),
    disposeSessionState: jest.fn(),
    abortConversion: jest.fn(),
    dispose: jest.fn(),
    selectionSet: { ids: [], clear: jest.fn(), add: jest.fn() }
  }))
}))

jest.mock('../src/app/AcApDocument', () => ({
  AcApDocument: jest.fn().mockImplementation(() => ({
    isReusableUntitled: true,
    destroy: jest.fn(),
    openMode: 0,
    database: {
      events: {
        openProgress: {
          addEventListener: jest.fn()
        }
      },
      ltscale: 1,
      celtscale: 1,
      lwdisplay: false,
      extents: {
        isEmpty: jest.fn(() => true)
      },
      tables: {
        blockTable: {
          modelSpace: {
            objectId: 'model-space'
          }
        }
      },
      currentSpaceId: 'model-space'
    }
  }))
}))

jest.mock('../src/app/AcApContext', () => ({
  AcApContext: jest.fn().mockImplementation((view, doc) => ({
    view,
    doc,
    suspend: jest.fn(),
    resume: jest.fn(),
    dispose: jest.fn()
  }))
}))

jest.mock('../src/plugin/AcApPluginManager', () => ({
  AcApPluginManager: jest.fn().mockImplementation(() => ({
    unloadAllPlugins: jest.fn(() => Promise.resolve()),
    setContext: jest.fn(),
    loadPluginsFromConfig: jest.fn(() =>
      Promise.resolve({ loaded: [], failed: [] })
    ),
    loadPluginsFromFolder: jest.fn(() =>
      Promise.resolve({ loaded: [], failed: [] })
    )
  }))
}))

jest.mock('../src/command/measure/AcApRegisterMeasureCommands', () => ({
  registerMeasureCommands: jest.fn(addSystemCommand => {
    addSystemCommand('measuredistance', 'measuredistance', {
      mode: 0
    })
  })
}))

jest.mock('../src/command/markup/AcApRegisterMarkupCommands', () => ({
  registerMarkupCommands: jest.fn(addSystemCommand => {
    addSystemCommand('markuptext', 'markuptext', { mode: 4 })
  })
}))

jest.mock('../src/command/AcApInstallDrawStyleSessionAccessory', () => ({
  acapInstallDrawStyleSessionAccessory: jest.fn(),
  acapGetDrawStyleSessionAccessory: jest.fn()
}))

jest.mock('../src/app/AcApRolloverTips', () => ({
  acapInstallRolloverTipsSync: jest.fn(),
  acapSyncRolloverTipsFromSettings: jest.fn()
}))

jest.mock('../src/app/AcApProgress', () => ({
  AcApProgress: jest.fn().mockImplementation(() => ({
    hide: jest.fn(),
    show: jest.fn(),
    setMessage: jest.fn(),
    setOverlayColor: jest.fn(),
    setPointerEventsBlocked: jest.fn()
  }))
}))

import { AcApDocManager } from '../src/app/AcApDocManager'
import { AcApSettingManager } from '../src/app/AcApSettingManager'
import { AcEdOpenMode } from '../src/editor/view/AcEdOpenMode'
import { AcTrView2d } from '../src/view'

function installLocalStorageMock() {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => {
        store.set(key, String(value))
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
      clear: () => {
        store.clear()
      }
    }
  })
}

describe('AcApDocManager profiles', () => {
  beforeEach(() => {
    installLocalStorageMock()
    ;(AcApDocManager as unknown as { _instance: unknown })._instance = undefined
    AcApSettingManager.resetInstanceForTesting()
    jest.mocked(AcTrView2d).mockClear()
  })

  afterEach(async () => {
    const manager = AcApDocManager.tryGetInstance()
    if (manager) await manager.destroy()
    AcApSettingManager.resetInstanceForTesting()
  })

  it('keeps registering draw commands when no profile is selected', () => {
    const manager = AcApDocManager.createInstance({ simpleUi: false })!
    expect(manager.profile).toBeUndefined()
    expect(manager.profileCommandSet).toBe('all')
    expect(manager.commandManager.lookupGlobalCmd('LINE')).toBeDefined()
    expect(manager.commandManager.lookupGlobalCmd('QNEW')).toBeDefined()
    expect(AcApSettingManager.instance.isShowCommandLine).toBe(true)
  })

  it('registers the viewer command set and hides the command line', () => {
    const manager = AcApDocManager.createInstance({
      profile: 'viewer',
      simpleUi: false
    })!
    expect(manager.profileCommandSet).toBe('viewer')
    expect(manager.commandManager.lookupGlobalCmd('ZOOM')).toBeDefined()
    expect(manager.commandManager.lookupGlobalCmd('OPEN')).toBeDefined()
    expect(
      manager.commandManager.lookupGlobalCmd('MEASUREDISTANCE')
    ).toBeDefined()
    expect(manager.commandManager.lookupGlobalCmd('LINE')).toBeUndefined()
    expect(manager.commandManager.lookupGlobalCmd('QNEW')).toBeUndefined()
    expect(manager.commandManager.lookupGlobalCmd('MARKUPTEXT')).toBeUndefined()
    expect(AcApSettingManager.instance.isShowCommandLine).toBe(false)
    expect(AcApSettingManager.instance.displayPaperBackground).toBe(false)
    expect(AcTrView2d).toHaveBeenCalledWith(
      expect.objectContaining({
        background: 0x000000,
        backgroundAlpha: 1
      })
    )
  })

  it('creates a transparent gis canvas and lets host settings win', () => {
    AcApSettingManager.configure({
      defaults: { isShowEntityInfo: false }
    })
    const manager = AcApDocManager.createInstance({
      profile: 'gis',
      simpleUi: false,
      settings: { isShowCommandLine: true }
    })!
    expect(manager.profileCommandSet).toBe('gis')
    expect(AcApSettingManager.instance.displayPaperBackground).toBe(false)
    expect(AcTrView2d).toHaveBeenCalledWith(
      expect.objectContaining({
        background: 0xffffff,
        backgroundAlpha: 0
      })
    )
    expect(AcApSettingManager.instance.isShowEntityInfo).toBe(false)
    expect(AcApSettingManager.instance.isShowCommandLine).toBe(true)
  })

  it('hides the command line for the gis profile by default', () => {
    AcApDocManager.createInstance({
      profile: 'gis',
      simpleUi: false
    })
    expect(AcApSettingManager.instance.isShowCommandLine).toBe(false)
  })

  it('applies editor profile open mode under host OPEN defaults', () => {
    const manager = AcApDocManager.createInstance({
      profile: 'editor',
      simpleUi: false,
      openDocumentDefaults: () => ({
        minimumChunkSize: 1000,
        progressiveRendering: true
      })
    })!
    expect(manager.resolveOpenDocumentDefaults()).toEqual(
      expect.objectContaining({
        mode: AcEdOpenMode.Write,
        progressiveRendering: true,
        textLoading: 'background'
      })
    )
  })

  it('does not leak profile or createInstance settings across remount', async () => {
    AcApDocManager.createInstance({
      profile: 'viewer',
      simpleUi: false,
      settings: { isShowStats: true }
    })
    expect(AcApSettingManager.instance.isShowCommandLine).toBe(false)
    expect(AcApSettingManager.instance.isShowStats).toBe(true)

    const first = AcApDocManager.instance
    const destroying = first.destroy()
    const second = AcApDocManager.createInstance({ simpleUi: false })!
    await destroying

    expect(second.profile).toBeUndefined()
    expect(second.profileCommandSet).toBe('all')
    expect(AcApSettingManager.instance.isShowCommandLine).toBe(true)
    expect(AcApSettingManager.instance.isShowStats).toBe(false)
    expect(second.commandManager.lookupGlobalCmd('LINE')).toBeDefined()
  })
})
