import {
  CAD_REDRAW_SPEC_SUMMARY,
  CAD_SCRIPT_API_SUMMARY
} from '@mlightcad/cad-script-core/script-api'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

import { toolResultToMcpContent } from './toolResult.js'

/**
 * MCP-only trigger prefix. MCP clients inject no agent prompt, so the tool
 * description is the only signal the model has for deciding when to call it.
 * Kept separate from the shared CAD_SCRIPT_API_SUMMARY so in-app CAD Agent
 * prompts stay unchanged.
 */
const CAD_MCP_SCRIPT_TRIGGER =
  'PRIMARY tool for ALL tasks about an opened DXF/DWG drawing: whenever the ' +
  'user asks to inspect, analyze, measure, count, list, find, summarize, or ' +
  'edit anything in the drawing, you MUST run a cad.* script here instead of ' +
  'answering from raw file contents or guessing. Call open_drawing first if ' +
  'no drawing is loaded.\n\n'

const visibleField = z
  .boolean()
  .optional()
  .describe(
    'Show a Chromium window so the user can watch the drawing. true = visible window (stays open). false/omit = headless (auto-closes after idle). Use true when the user asks to see the result; use headless for batch work. Changing this after a session started rebuilds the browser and resets drawing state.'
  )

/**
 * Input schema for `execute_cad_script`.
 *
 * Kept in sync with {@link createCadToolCatalog} in `@mlightcad/cad-script-core`
 * (`code` first so streaming providers do not finalize on `intent` alone).
 */
export const executeCadScriptInputSchema = {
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
    ),
  visible: visibleField
}

/**
 * Input schema for MCP-only document lifecycle tool `open_drawing`.
 */
export const openDrawingInputSchema = {
  path: z
    .string()
    .optional()
    .describe(
      'Local .dxf/.dwg path or http(s) URL. Omit to create a blank ISO template drawing.'
    ),
  mode: z
    .enum(['read', 'write'])
    .optional()
    .describe(
      'Open mode. Default: write when path is omitted, read when path is set. Use write to edit an existing file.'
    ),
  visible: visibleField
}

export interface RegisterCadMcpToolsOptions {
  /**
   * Opens a drawing (or blank template) in the CAD session.
   */
  openDrawing: (input: {
    path?: string
    mode?: 'read' | 'write'
    visible?: boolean
  }) => Promise<{ ok: true; title: string; mode: 'read' | 'write' }>
  /**
   * Runs `execute_cad_script` against the live CadSession (typically in-page).
   */
  executeCadScript: (input: {
    code: string
    intent?: string
    visible?: boolean
  }) => Promise<unknown>
}

/**
 * Registers the script-first CAD tool surface on an MCP server.
 *
 * Tools:
 * - `open_drawing` — document lifecycle, MCP-specific (browser visibility,
 *   local path / URL). The agent-core catalog has its own opt-in `new_drawing`
 *   tool for in-page hosts; MCP does not opt in so the two never collide.
 * - `execute_cad_script` — same catalog tool as the in-app CAD Agent / Script
 *   panel on both cad-simple-viewer and cad-viewer hosts
 *
 * @param server - MCP server instance
 * @param options - Session-backed executors
 */
export function registerCadMcpTools(
  server: McpServer,
  options: RegisterCadMcpToolsOptions
): void {
  // MCP SDK + zod generics often hit TS2589; register via a loose shim.
  const register = server.registerTool.bind(server) as (
    name: string,
    config: {
      description: string
      inputSchema: Record<string, z.ZodTypeAny>
    },
    handler: (input: Record<string, unknown>) => Promise<{
      content: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; data: string; mimeType: string }
      >
      isError?: boolean
    }>
  ) => void

  register(
    'open_drawing',
    {
      description:
        'ALWAYS call this tool first when the user asks to open, view, inspect, analyze, read, measure, or extract information from a DXF/DWG drawing (local path or http(s) URL), or provides a .dwg/.dxf file to look at. Without it the drawing is not loaded and no drawing script can run. Omit path to create a blank ISO template. Call before editing an existing file. Drawing ops use execute_cad_script. Pass visible=true when the user should see the browser/drawing; omit or false for headless (auto-closes after idle).',
      inputSchema: openDrawingInputSchema
    },
    async input => {
      try {
        const result = await options.openDrawing({
          path: input.path as string | undefined,
          mode: input.mode as 'read' | 'write' | undefined,
          visible: input.visible as boolean | undefined
        })
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(result) }]
        }
      } catch (error) {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                ok: false,
                error: error instanceof Error ? error.message : String(error)
              })
            }
          ],
          isError: true
        }
      }
    }
  )

  register(
    'execute_cad_script',
    {
      // MCP clients get no agent prompt, so the trigger and redraw spec ride along here.
      description: `${CAD_MCP_SCRIPT_TRIGGER}${CAD_SCRIPT_API_SUMMARY}\n\n${CAD_REDRAW_SPEC_SUMMARY}`,
      inputSchema: executeCadScriptInputSchema
    },
    async input => {
      try {
        const raw = await options.executeCadScript({
          code: input.code as string,
          intent: input.intent as string | undefined,
          visible: input.visible as boolean | undefined
        })
        return toolResultToMcpContent(
          raw as import('@mlightcad/cad-script-core').ToolResult
        )
      } catch (error) {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                success: false,
                message: 'Script execution failed',
                error: error instanceof Error ? error.message : String(error)
              })
            }
          ],
          isError: true
        }
      }
    }
  )
}
