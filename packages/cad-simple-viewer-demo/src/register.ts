import { registerLazyAgentPlugin } from '@mlightcad/cad-agent-plugin/register'
import { registerLazyHtmlPlugin } from '@mlightcad/cad-html-plugin/register'
import { registerLazyLlmPlugin } from '@mlightcad/cad-llm-plugin/register'
import { registerLazyPaddleOcrPlugin } from '@mlightcad/cad-paddleocr-plugin/register'
import { registerLazyPdfPlugin } from '@mlightcad/cad-pdf-plugin/register'
import { registerLazyCadScriptPlugin } from '@mlightcad/cad-script-plugin/register'
import { registerLazySvgPlugin } from '@mlightcad/cad-svg-plugin/register'
import { log } from '@mlightcad/data-model'

import { registerGoogleDriveFromEnv } from './googleDriveEnv'
import { registerOneDriveFromEnv } from './onedriveEnv'

/** DocManager whose plugin manager last received lazy plugin stubs. */
let lazyPluginsRegisteredFor:
  | import('@mlightcad/cad-simple-viewer').AcApDocManager
  | undefined

/**
 * Registers export plugins and optional cloud data sources used by this example.
 *
 * Import from each plugin's `/register` subpath so only the registration stub is in the
 * initial bundle; plugin code loads when a trigger command runs.
 * Safe to call multiple times; registration runs once per DocManager instance so
 * destroy → remount re-binds lazy plugins to the new plugin manager.
 */
export const registerLazyPlugins = async () => {
  const { AcApDocManager } = await import('@mlightcad/cad-simple-viewer')
  const manager = AcApDocManager.instance
  if (lazyPluginsRegisteredFor === manager) {
    return
  }
  lazyPluginsRegisteredFor = manager

  const pluginManager = manager.pluginManager
  registerLazyHtmlPlugin(pluginManager, {
    viewerRuntimeUrl: './viewer-runtime.iife.js'
  })
  registerLazyPdfPlugin(pluginManager)
  registerLazySvgPlugin(pluginManager)
  // Local PaddleOCR before the LLM recognizer so unread lines fall back.
  registerLazyPaddleOcrPlugin(pluginManager, {
    wasmPaths: './vendor/onnxruntime/'
  })
  // Shared AI model settings (`llmsettings`): used by the agent and by
  // `pdftext` text recognition.
  registerLazyLlmPlugin(pluginManager)
  registerLazyAgentPlugin(pluginManager)
  registerLazyCadScriptPlugin(pluginManager)

  try {
    const registered = await registerOneDriveFromEnv(pluginManager)
    if (registered) {
      log.info('[example] OneDrive data source registered')
    }
  } catch (error) {
    log.warn('OneDrive plugin not available:', error)
  }

  try {
    const registered = await registerGoogleDriveFromEnv(pluginManager)
    if (registered) {
      log.info('[example] Google Drive data source registered')
    }
  } catch (error) {
    log.warn('Google Drive plugin not available:', error)
  }
}
