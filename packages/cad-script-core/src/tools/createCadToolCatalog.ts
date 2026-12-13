import { z } from 'zod'

import type { CadScriptLimits } from '../script/createCadScriptHost.js'
import { executeCadScript } from '../script/executeCadScript.js'
import { CAD_SCRIPT_API_SUMMARY } from '../script/scriptApi.js'
import type { CadSession } from '../session/CadSession.js'
import type { CadToolDefinition } from './types.js'

/** Stable name of the document-lifecycle tool in {@link createCadToolCatalog}. */
export const CAD_NEW_DRAWING_TOOL_NAME = 'new_drawing'

/** Options for {@link createCadToolCatalog}. */
export interface CadToolCatalogOptions {
  /**
   * When `false`, `cad.view.capturePreview` queues are not fulfilled and the
   * tool description tells the model not to call it. Default `true`.
   *
   * Previews also count as disabled when the session has no
   * {@link CadSession.capturePreview}.
   */
  allowPreviewCapture?: boolean
  /**
   * Exposes `new_drawing` when the session implements
   * {@link CadSession.newDrawing}. Default `false`: document lifecycle changes
   * the active drawing, so only hosts that want the model to replace it opt in.
   * Hosts with their own document tool (e.g. MCP `open_drawing`) leave this off.
   */
  allowNewDrawing?: boolean
  /**
   * Overrides default script tick / wall-clock limits (100k ticks / 2s).
   * MCP and batch runners should raise these for large drawings.
   */
  scriptLimits?: Partial<CadScriptLimits>
}

/**
 * Builds the tool catalog for one session.
 *
 * Script-first: `execute_cad_script` is always present, and drawing context is
 * available as `cad.drawing` inside the script. Hosts may opt into the
 * `new_drawing` lifecycle tool with `allowNewDrawing`. Chat, MCP, and WebMCP
 * adapters should call this instead of declaring tools themselves.
 *
 * @param session - Drawing access captured by every tool in the catalog. Use
 *   `createDatabaseSession` for a drawing without a viewer.
 * @param options - Catalog behavior (e.g. whether screenshots are allowed).
 * @returns Tool definitions in a stable order.
 */
export function createCadToolCatalog(
  session: CadSession,
  options: CadToolCatalogOptions = {}
): CadToolDefinition[] {
  const canRender = typeof session.capturePreview === 'function'
  const allowPreviewCapture = options.allowPreviewCapture !== false && canRender
  const scriptLimits = options.scriptLimits
  const reason = canRender
    ? 'Screenshot capture is disabled\nfor this session.'
    : 'This session has no\nrenderer, so screenshots are not available.'
  const description = allowPreviewCapture
    ? CAD_SCRIPT_API_SUMMARY
    : `${CAD_SCRIPT_API_SUMMARY}

IMPORTANT: cad.view.capturePreview is DISABLED in this session. Do not call it.
Verify geometry only with cad.measure (check / report). ${reason}`

  const tools: CadToolDefinition[] = [
    {
      name: 'execute_cad_script',
      description,
      access: 'write',
      // `code` must be first: providers may finalize tool args when the buffer
      // is valid JSON. Emitting a complete `{intent}` object before `code`
      // causes premature finalize and leaves the call stuck without execution.
      inputSchema: z.object({
        code: z
          .string()
          .min(1)
          .describe(
            'JavaScript function body using cad.* (required). Prefer short scripts; for complex drawings use multiple calls.'
          ),
        intent: z
          .string()
          .max(200)
          .optional()
          .describe(
            'Optional short label for the tool result. Never send intent alone — code is required. Prefer emitting code before intent.'
          )
      }),
      execute: (input: unknown) => {
        const args = input as { code: string; intent?: string }
        return executeCadScript(args, session, {
          fulfillPreviews: allowPreviewCapture,
          limits: scriptLimits
        })
      }
    }
  ]

  if (options.allowNewDrawing && typeof session.newDrawing === 'function') {
    const create = session.newDrawing.bind(session)
    tools.push({
      name: CAD_NEW_DRAWING_TOOL_NAME,
      description:
        'Create a new blank, writable drawing from the host default template and make it active. Use ONLY when the user asks for a new drawing, or when no writable drawing is available and you need one to draw into. WARNING: this replaces the active document; unsaved work in it is discarded. Drawing, queries, edits, selection and zoom are done with execute_cad_script after this call.',
      access: 'write',
      inputSchema: z.object({
        title: z
          .string()
          .max(200)
          .optional()
          .describe('Optional title hint for the new document.')
      }),
      execute: async (input: unknown) => {
        const args = (input ?? {}) as { title?: string }
        try {
          const created = await create({ title: args.title })
          return {
            success: true,
            message: `New drawing ready: ${created.title}. Use execute_cad_script to draw into it.`
          }
        } catch (error) {
          return {
            success: false,
            message: 'Could not create a new drawing.',
            error: error instanceof Error ? error.message : String(error)
          }
        }
      }
    })
  }
  return tools
}
