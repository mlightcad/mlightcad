import {
  type CadSession,
  CadSessionOpenMode,
  createDatabaseSession
} from '@mlightcad/cad-agent-core'
import {
  acapLlmLoadConfig,
  acapLlmResolveActiveSettings
} from '@mlightcad/cad-llm-plugin'
import { AcDbDatabase, type AcDbEntityEventArgs } from '@mlightcad/data-model'

import type { FlowGenerationReporter } from './generation.js'
import { runRedrawAgent } from './redrawAgent.js'

/** Options controlling where the restored drawing is drawn and how it reports. */
export interface RestoreDrawingOptions {
  /**
   * Session used by the drawing agent. When bound to the live viewer the
   * `entityAppended` events make every drawn entity appear on the canvas as it
   * is created; a headless session is used when omitted.
   */
  session?: CadSession
  /**
   * Resolves the session right before the drawing agent runs. Prefer this
   * over `session`: the live document may have been closed, replaced by a
   * read-only attachment preview, or never created at all between task start
   * and the tool call.
   */
  resolveSession?: () => Promise<CadSession>
  /** Receives generation stages and the growing entity count. */
  onProgress?: FlowGenerationReporter
  /** Cancels the model / tool loop. */
  abortSignal?: AbortSignal
}

export interface RestoreResult {
  database: AcDbDatabase
  dxf: string
  /** Final agent report (status, compare verdict, unresolved items). */
  report: string
  /** Number of entities in the generated drawing. */
  entityCount: number
}

/** Converts a File into a data URL accepted by AI SDK vision models. */
function toDataUrl(file: File, bytes: ArrayBuffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () =>
      reject(reader.error ?? new Error('Cannot read image'))
    reader.readAsDataURL(new Blob([bytes], { type: file.type }))
  })
}

/** A writable in-memory document used as a preview fallback. */
function headlessSession(fileName: string): CadSession {
  return createDatabaseSession(new AcDbDatabase(), {
    title: fileName.replace(/\.[^.]+$/, ''),
    openMode: CadSessionOpenMode.Write
  })
}

/**
 * `cad.redraw.draw` makes `validateCadScript` flag the script as an edit, so
 * `executeCadScript` rejects anything but a Write-mode document with
 * `read_only` / `no_document`. Repair the target here instead of letting the
 * whole generation task fail on an environment detail.
 */
async function resolveWritableSession(
  fileName: string,
  options: RestoreDrawingOptions
): Promise<CadSession> {
  let session = options.session
  if (options.resolveSession) {
    try {
      session = (await options.resolveSession()) ?? session
    } catch {
      // The live viewer is optional; a headless drawing still produces the DXF.
    }
  }
  return session?.getDocument()?.openMode === CadSessionOpenMode.Write
    ? session
    : headlessSession(fileName)
}

/** Throws an AbortError so callers can distinguish Stop from a real failure. */
function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return
  const error = new Error('Aborted')
  error.name = 'AbortError'
  throw error
}

/** Counts the entities in model space (authoritative after the agent loop). */
function modelSpaceCount(database: AcDbDatabase): number {
  return [...database.tables.blockTable.modelSpace.newIterator()].length
}

/** Keeps the agent report short enough for the result / check strip. */
function shortReport(text: string, steps: number, toolCalls: number): string {
  const prefix = `Redraw agent (${steps} steps, ${toolCalls} tool calls)`
  const detail = text.trim().replace(/\s+/g, ' ').slice(0, 300)
  return detail ? `${prefix}: ${detail}` : prefix
}

/**
 * Reconstructs an editable drawing from an image using the same `cad.redraw`
 * agent loop as `cad-agent-plugin`, returning an in-memory DXF.
 *
 * The vision model is no longer asked for a one-shot script: a tool-calling
 * agent gets cad-agent-plugin's system prompt, the shared `cad-agent-core`
 * tool catalog bound to a writable session, the reference image for
 * `cad.redraw.compare`, and the batch (no-questions) redraw hint. It analyzes,
 * calibrates, builds a spec with real dimension / text entities, draws,
 * inspects, compares and fixes over several rounds. `entityAppended` events
 * still drive the live canvas and the progress strip.
 */
export async function restoreDrawingFromImage(
  file: File,
  bytes: ArrayBuffer,
  options: RestoreDrawingOptions = {}
): Promise<RestoreResult> {
  const config = await acapLlmLoadConfig()
  const settings = acapLlmResolveActiveSettings(config)
  if (!settings.apiKey) throw new Error('LLM is not configured')
  const image = await toDataUrl(file, bytes)
  throwIfAborted(options.abortSignal)
  options.onProgress?.({ phase: 'vision', entityCount: 0 })
  const session = await resolveWritableSession(file.name, options)
  throwIfAborted(options.abortSignal)
  const database = session.getDocument()?.database
  if (!database) throw new Error('No drawing is available for the restore')

  let appended = 0
  const onAppended = (args: AcDbEntityEventArgs): void => {
    const entities = Array.isArray(args.entity) ? args.entity : [args.entity]
    appended += entities.filter(Boolean).length
    options.onProgress?.({ phase: 'drawing', entityCount: appended })
  }
  database.events.entityAppended.addEventListener(onAppended)

  let agentResult: Awaited<ReturnType<typeof runRedrawAgent>>
  try {
    agentResult = await runRedrawAgent({
      settings,
      session,
      imageDataUrl: image,
      abortSignal: options.abortSignal
    })
  } finally {
    database.events.entityAppended.removeEventListener(onAppended)
  }

  throwIfAborted(options.abortSignal)
  // Re-read the document: a session is allowed to swap its database. Count
  // from model space only — entityAppended events also fire for transactions
  // that are rolled back, so trusting `appended` could download an empty DXF.
  const finalDatabase = session.getDocument()?.database ?? database
  const entityCount = modelSpaceCount(finalDatabase)
  if (entityCount === 0) {
    throw new Error(
      `No entities were created while generating the drawing${agentResult.text ? `: ${agentResult.text.slice(0, 200)}` : ''}`
    )
  }
  session.getView()?.zoomToFitDrawing()
  const raw = finalDatabase.dxfOut(undefined, 6)
  const dxf = typeof raw === 'string' ? raw : new TextDecoder().decode(raw)
  options.onProgress?.({ phase: 'done', entityCount })
  return {
    database: finalDatabase,
    dxf,
    report: shortReport(
      agentResult.text,
      agentResult.steps,
      agentResult.toolCalls
    ),
    entityCount
  }
}
