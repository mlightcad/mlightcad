import type { CadSession } from '@mlightcad/cad-agent-core'
import type { AcApLocale } from '@mlightcad/cad-simple-viewer'
import type { AcDbDatabase } from '@mlightcad/data-model'

import type { FlowGenerationReporter } from '../core/generation.js'
import type { FlowResult } from '../core/runner.js'
import type { FlowAttachedFile } from '../core/specialTasks.js'
import { ensureGenerationSession, liveCadSession } from '../viewer.js'

/**
 * Live state shared between the Vue app and the agent tools.
 *
 * Tools read through these getters on every invocation so a fresh attachment,
 * parameter edit, or locale change is visible to the next agent step.
 */
export interface FlowAgentRuntime {
  /** File shown by the active panel tab (used for naming and single-file fallback). */
  getAttached(): FlowAttachedFile | null
  /** Every attached file in tab order; task tools process all applicable ones. */
  getAttachedFiles(): FlowAttachedFile[]
  /** Parameter values from the composer. */
  getParams(): Record<string, string>
  /** Extra instruction typed by the user. */
  getPrompt(): string
  /** UI locale used for the system prompt and the final answer. */
  getLocale(): AcApLocale
  /** Opens (once) the attached CAD drawing and returns its database. */
  getDatabase(): Promise<AcDbDatabase | null>
  /** Element hosting the CAD canvas in the right-hand panel, if mounted. */
  getViewerContainer(): HTMLElement | null
  /** Caches the latest structured result (text output + on-demand Excel). */
  setResult(result: FlowResult): void
  /** Latest structured result, used by the on-demand Excel export tool. */
  getResult(): FlowResult | null
  /** Publishes the agent's final prose as the AI summary. */
  onNarrative(text: string): void
  /** Publishes image-to-drawing progress for the right-hand panel. */
  reportGeneration: FlowGenerationReporter
}

/**
 * Builds the CAD script session the same way `cad-agent-plugin` does:
 * `createDocManagerSession` reads the live `AcApDocManager` singleton, and
 * `withViewerDefaults` fills in the viewer edit / export / preview hooks that
 * `@mlightcad/cad-script-core` cannot provide by itself.
 */
export function createFlowSession(): CadSession {
  return liveCadSession()
}

/**
 * Resolves a writable session for the restore tool at call time, so a failed
 * `prepareGeneration`, a closed tab or a read-only document cannot turn the
 * generation task into a `read_only` / `no_document` failure.
 */
export function ensureFlowGenerationSession(
  container: HTMLElement | null
): Promise<CadSession> {
  return ensureGenerationSession(container ?? undefined, true)
}
