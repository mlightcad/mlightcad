import {
  createCadToolCatalog,
  type ToolResult
} from '@mlightcad/cad-agent-core'
import { jsonSchema, type Schema, tool, type ToolSet } from 'ai'

import { mergeFlowResults } from '../core/batch.js'
import { loadConventionPacks } from '../core/conventionStore.js'
import type { FlowExcelLayout } from '../core/excelLayout.js'
import { createExcelExportLatch } from '../core/excelOnce.js'
import type { ExtractionTask, FlowResult } from '../core/runner.js'
import { runExtraction } from '../core/runner.js'
import {
  flowExportDrawing,
  flowExportExcel,
  flowPrepareDatabase,
  flowRestoreDrawing
} from '../core/specialTasks.js'
import type { SummaryProfile } from '../core/summary.js'
import type { FlowTask } from '../core/tasks.js'
import { jsonToolModelOutput, jsonToolValue } from '../core/toolOutput.js'
import type { FlowAgentRuntime } from './flowAgentRuntime.js'
import {
  createFlowSession,
  ensureFlowGenerationSession
} from './flowAgentRuntime.js'

/** Tool names the task-completion guard waits for. */
export const FLOW_EXTRACTION_TOOL = 'flow_run_extraction'
export const FLOW_EXPORT_TOOL = 'flow_export_drawing'
export const FLOW_RESTORE_TOOL = 'flow_restore_image'
/** Drawing edits go through the shared CAD script tool (no flow_* wrapper). */
export const FLOW_SCRIPT_TOOL = 'execute_cad_script'
/** On-demand Excel export; never part of a task's required tool. */
export const FLOW_EXCEL_TOOL = 'flow_export_excel'

/** Max rows returned to the model so the final text answer can be complete. */
const MAX_RESULT_ROWS = 60

/** Maps a selected UI task to the tool that must run before the turn is done. */
export function expectedFlowTool(task: FlowTask): string {
  if (task.extraction) return FLOW_EXTRACTION_TOOL
  if (task.kind === 'restore-image') return FLOW_RESTORE_TOOL
  if (task.kind === 'modify-drawing' || task.kind === 'auto-dimension') {
    return FLOW_SCRIPT_TOOL
  }
  return FLOW_EXPORT_TOOL
}

/** Keeps tool results small enough to stay useful inside the context window. */
function compactJson(value: unknown): unknown {
  if (value === undefined) return null
  try {
    const text = JSON.stringify(value)
    return text.length <= 12000
      ? jsonToolValue(value)
      : { truncated: true, preview: text.slice(0, 12000) }
  } catch {
    return String(value)
  }
}

function compactResult(result: FlowResult, instruction: string): unknown {
  return {
    ok: true,
    task: result.task,
    convention: { id: result.convention.id, name: result.convention.name },
    // A batch can mix convention packs; list them all so the final answer
    // attributes each drawing correctly.
    ...(result.conventions
      ? {
          conventions: result.conventions.map(c => ({ id: c.id, name: c.name }))
        }
      : {}),
    ...(instruction.trim() ? { instruction: instruction.trim() } : {}),
    tables: result.tables.map(table => ({
      title: table.title,
      columns: table.columns,
      rowCount: table.rows.length,
      rowsTruncated: table.rows.length > MAX_RESULT_ROWS,
      rows: table.rows
        .slice(0, MAX_RESULT_ROWS)
        .map(row => row.map(cell => (cell == null ? '' : String(cell))))
    })),
    checks: result.checks,
    // One entry per table so a multi-drawing merge does not hide the other
    // files' facts behind the first table.
    facts: result.tables.map(table => ({
      table: table.title,
      data: compactJson(table.json)
    }))
  }
}

/** CAD attachments (task target for extraction / conversion tools). */
function cadAttachments(runtime: FlowAgentRuntime) {
  return runtime.getAttachedFiles().filter(item => !item.isImage)
}

/** Image attachments (task target for the image-restoration tool). */
function imageAttachments(runtime: FlowAgentRuntime) {
  return runtime.getAttachedFiles().filter(item => item.isImage)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Builds the tool set for one CAD Flow agent.
 *
 * `execute_cad_script` comes straight from the `cad-agent-core` tool catalog
 * (the same catalog `cad-agent-plugin` uses), bound to a live viewer session.
 * The `flow_*` tools wrap cad-flow's deterministic engines so the model can
 * act on the drawing, answer in plain text and export Excel on demand.
 */
export function createFlowTools(runtime: FlowAgentRuntime): ToolSet {
  // One Excel download per agent turn: createFlowAgent rebuilds the tool set
  // on every user turn, so the latch lives exactly as long as one turn.
  const exportExcelOnce = createExcelExportLatch((layout: FlowExcelLayout) => {
    const result = runtime.getResult()
    if (!result || result.tables.length === 0) {
      throw new Error(
        'No extraction result is available. Run an extraction task first.'
      )
    }
    return flowExportExcel(result, runtime.getAttached(), layout)
  })

  const session = createFlowSession()
  const catalog = createCadToolCatalog(session, {
    allowPreviewCapture: false
  })

  const scriptTools = Object.fromEntries(
    catalog.map(entry => [
      entry.name,
      tool<unknown, ToolResult>({
        description: entry.description,
        inputSchema: entry.inputSchema as unknown as Schema<unknown>,
        execute: async (input: unknown) => entry.execute(input),
        // cad-flow disables screenshots, so JSON output is enough. Stripping
        // image payloads also avoids sending bulky data URLs to the model.
        toModelOutput: (output: ToolResult) => {
          const { images: _images, ...rest } = output ?? ({} as ToolResult)
          return jsonToolModelOutput(rest)
        }
      })
    ])
  )

  const tools = {
    ...scriptTools,

    [FLOW_EXTRACTION_TOOL]: tool({
      description:
        'Run a deterministic extraction engine on EVERY attached DWG / DXF drawing in one call, cache the merged structured result for on-demand Excel export (one sheet group per file), and return the per-file rows, checks and grounded facts for the final text answer. Required for every Info Extraction task. Call it once; it handles all attached drawings.',
      inputSchema: jsonSchema<{
        task: ExtractionTask
        profile?: SummaryProfile
        instruction?: string
      }>({
        type: 'object',
        properties: {
          task: {
            type: 'string',
            enum: ['title-block', 'bom', 'dimensions', 'summary'],
            description: 'Extraction engine matching the selected task.'
          },
          profile: {
            type: 'string',
            enum: [
              'overview',
              'handover',
              'review',
              'quantity',
              'archive',
              'health'
            ],
            description:
              'Summary profile. Defaults to the value selected in the composer.'
          },
          instruction: {
            type: 'string',
            description: 'Optional extra instruction typed by the user.'
          }
        },
        required: ['task'],
        additionalProperties: false
      }),
      toModelOutput: jsonToolModelOutput,
      execute: async input => {
        const files = cadAttachments(runtime)
        if (!files.length) {
          return {
            ok: false,
            error: 'Attach at least one DWG / DXF drawing first.'
          }
        }
        try {
          const profile = (input.profile ??
            runtime.getParams().profile ??
            'overview') as SummaryProfile
          const packs = loadConventionPacks()
          const entries = []
          for (const attached of files) {
            const database = await flowPrepareDatabase(attached)
            if (!database) {
              throw new Error(`Could not open ${attached.file.name}`)
            }
            entries.push({
              fileName: attached.file.name,
              result: runExtraction(
                input.task,
                { database, fileName: attached.file.name },
                packs,
                profile
              )
            })
          }
          const merged = mergeFlowResults(entries)
          runtime.setResult(merged)
          return compactResult(merged, input.instruction ?? runtime.getPrompt())
        } catch (error) {
          return { ok: false, error: errorMessage(error) }
        }
      }
    }),

    [FLOW_EXPORT_TOOL]: tool({
      description:
        'Export EVERY attached DWG / DXF drawing to PDF, HTML or PNG in one call, downloading one output file per drawing. Required for every Drawing Conversion task. The export options the user selected in the composer are applied automatically by this tool (PDF framing, layouts, text / color mode; HTML background, viewer mode, validity, packaging, …; PNG resolution); do not invent or pass them. Call it once; it handles all attached drawings. Returns one file name and size per drawing.',
      inputSchema: jsonSchema<{ format: 'pdf' | 'html' | 'png' }>({
        type: 'object',
        properties: {
          format: {
            type: 'string',
            enum: ['pdf', 'html', 'png'],
            description: 'Export format matching the selected task.'
          }
        },
        required: ['format'],
        additionalProperties: false
      }),
      toModelOutput: jsonToolModelOutput,
      execute: async ({ format }) => {
        const files = cadAttachments(runtime)
        if (!files.length) {
          return {
            ok: false,
            error: 'Attach at least one DWG / DXF drawing first.'
          }
        }
        try {
          const params = runtime.getParams()
          const outputs = []
          for (const attached of files) {
            outputs.push(await flowExportDrawing(format, attached, params))
          }
          runtime.setResult({
            task: `export-${format}`,
            convention: loadConventionPacks()[0]!,
            tables: [],
            checks: outputs.map(output => ({
              level: 'pass' as const,
              message: `${output.fileName} (${output.byteLength} bytes)`
            }))
          })
          return { ok: true, files: outputs }
        } catch (error) {
          return { ok: false, error: errorMessage(error) }
        }
      }
    }),

    [FLOW_EXCEL_TOOL]: tool({
      description:
        'Export the most recent extraction result to an Excel (.xlsx) workbook and download it, one sheet per result table. ONLY call this when the user EXPLICITLY asks to output / export / download the information as Excel, XLSX, a spreadsheet or a table file, and call it AT MOST ONCE per user turn. A repeated call returns the same file name without downloading again. Set layout to "attribute-value" when the user wants the first column to be the attribute / property name and the second column its value (a two-column transposed list). That layout works only for a single-row result: a multi-row result returns ok:false with a clear explanation and downloads nothing. Never call it for a normal task: all results are shown as plain text by default.',
      inputSchema: jsonSchema<{
        reason?: string
        layout?: FlowExcelLayout
      }>({
        type: 'object',
        properties: {
          reason: {
            type: 'string',
            description:
              'The user wording that explicitly requested Excel / XLSX output.'
          },
          layout: {
            type: 'string',
            enum: ['table', 'attribute-value'],
            description:
              'Output layout. Default table: header row plus one row per record. attribute-value: transpose a single-row result into two columns, first the attribute/property name, second its value. Use it when the user asks for that two-column shape; it returns an explicit error for results with multiple rows.'
          }
        },
        additionalProperties: false
      }),
      toModelOutput: jsonToolModelOutput,
      execute: async ({ layout }) => {
        try {
          const { output, duplicate } = exportExcelOnce(layout ?? 'table')
          return {
            ok: true,
            ...output,
            // A repeated call reports the same file instead of downloading
            // again, so the model stops re-calling the tool.
            ...(duplicate
              ? {
                  note: 'Already downloaded in this turn; no duplicate file created.'
                }
              : {})
          }
        } catch (error) {
          return { ok: false, error: errorMessage(error) }
        }
      }
    }),

    [FLOW_RESTORE_TOOL]: tool({
      description:
        'Reconstruct an editable DXF drawing from EVERY attached drawing image in one call, downloading one DXF per image. Runs the same cad.redraw agent loop as the CAD Agent plugin (analyze, calibrate, validate, draw, inspect, pixel-compare and fix), so legible text and real dimension entities are reproduced. DXF is the only supported output format. Required for the Drawing Generation task. Call it once; it handles all attached images.',
      inputSchema: jsonSchema<Record<string, never>>({
        type: 'object',
        properties: {},
        additionalProperties: false
      }),
      toModelOutput: jsonToolModelOutput,
      execute: async (_input, { abortSignal }) => {
        const files = imageAttachments(runtime)
        if (!files.length) {
          return {
            ok: false,
            error: 'Attach at least one drawing image first.'
          }
        }
        const checks: Array<{ level: 'pass' | 'warn'; message: string }> = []
        const outputs: Array<{
          fileName: string
          dxfLength: number
          entityCount: number
        }> = []
        try {
          for (const [index, attached] of files.entries()) {
            // Drawing into the live viewer session makes every created entity
            // appear on the canvas while the generation is still running.
            // The signal is what actually stops the redraw agent loop (and the
            // drawing tools it invokes) when the user presses Stop. A fresh
            // writable document is created per image (force = true).
            const output = await flowRestoreDrawing(attached, {
              resolveSession: () =>
                ensureFlowGenerationSession(runtime.getViewerContainer()),
              onProgress: state =>
                runtime.reportGeneration({
                  ...state,
                  fileName: `${attached.file.name} (${index + 1}/${files.length})`
                }),
              abortSignal
            })
            outputs.push({
              fileName: output.fileName,
              dxfLength: output.dxfLength,
              entityCount: output.entityCount
            })
            checks.push({ level: 'pass', message: output.fileName })
            checks.push({ level: 'warn', message: output.report })
          }
          runtime.setResult({
            task: 'restore-image',
            convention: loadConventionPacks()[0]!,
            tables: [],
            checks
          })
          return { ok: true, files: outputs }
        } catch (error) {
          // A user-initiated stop is not a generation failure; the composer
          // clears the progress strip itself.
          if (
            abortSignal?.aborted ||
            (error instanceof Error && error.name === 'AbortError')
          ) {
            return { ok: false, error: 'Generation stopped' }
          }
          runtime.reportGeneration({
            phase: 'error',
            entityCount: 0,
            detail: errorMessage(error)
          })
          return { ok: false, error: errorMessage(error) }
        }
      }
    })
  }

  // The AI SDK's ToolSet erases per-tool input types; the cast only widens the
  // static view, the schemas are still sent to the provider verbatim.
  return tools as unknown as ToolSet
}
