import {
  acapSetRedrawReferenceImages,
  appendImageRedrawHint,
  buildCadAgentSystemPrompt,
  type CadSession,
  createCadToolCatalog,
  type ToolResult
} from '@mlightcad/cad-agent-core'
import {
  acapLlmCreateModel,
  type AcApLlmSettings,
  acapLlmSkipDataUrlDownload
} from '@mlightcad/cad-llm-plugin'
import {
  Experimental_Agent as Agent,
  type ModelMessage,
  type Schema,
  stepCountIs,
  tool,
  type ToolSet
} from 'ai'

import { jsonToolValue } from './toolOutput.js'

/**
 * Max model <-> tool steps for one restore run. Mirrors
 * `MAX_AGENT_STEPS_SIMPLE` in cad-agent-plugin: an image redraw needs several
 * script rounds (spec, draw, inspect, compare, fixes).
 */
export const MAX_RESTORE_AGENT_STEPS = 50

const RESTORE_INSTRUCTION = `Reconstruct the engineering drawing in the attached
image as editable CAD geometry in the current writable drawing.

This is an automated batch task with no interactive user: do NOT ask questions.
The user's frame preference is already stated: include the sheet border / title
block (图框) when visible.

Follow the IMAGE REDRAW workflow from your system prompt inside
execute_cad_script: analyze the whole image, calibrate, build a cad.redraw
spec, then validate → draw → inspect → cad.redraw.compare, and fix /
re-compare until the verdict is acceptable. Choose the profile from the image
(general for a dimensioned engineering drawing so annotations are drawn too,
visual-trace for a sketch without readable sizes). Use real annotation entity
types (linear_dimension, aligned_dimension, diameter_dimension,
radial_dimension, leader, text / mtext, table) instead of faking dimensions
with lines and text, and copy legible text exactly. Finish only after
redrawCompare appears in a tool result.`

/**
 * Converts a CAD tool result into AI SDK multimodal tool-result output.
 *
 * Identical to cad-agent-plugin's adapter: screenshots from
 * `cad.view.capturePreview` and `cad.redraw.compare` overlays are attached as
 * media parts so the model can see the compare verdict's visual evidence.
 */
function toCadToolModelOutput(output: unknown) {
  const result = output as ToolResult
  if (!result || typeof result !== 'object') {
    return { type: 'json' as const, value: jsonToolValue(output) as never }
  }
  const { images: _images, ...rest } = result
  if (!result.images?.length) {
    return {
      type: 'json' as const,
      value: jsonToolValue(rest) as never
    }
  }
  const compareImages = (result.redrawCompare ?? []).filter(
    entry => entry.ok
  ).length
  const summary = jsonToolValue(rest)
  const summaryObject =
    summary && typeof summary === 'object' && !Array.isArray(summary)
      ? summary
      : {}
  const content: Array<
    | { type: 'text'; text: string }
    | { type: 'media'; data: string; mediaType: string }
  > = [
    {
      type: 'text',
      text: JSON.stringify({
        ...summaryObject,
        imageCount: result.images.length,
        note:
          compareImages > 0
            ? 'Images attached as media parts: capturePreview screenshots first, then for each successful cad.redraw.compare an overlay (reference faded, green = matched, red = missing, blue = extra) and a difference image (red = missing, blue = extra).'
            : 'Screenshot(s) attached as media parts for visual review.'
      })
    }
  ]
  for (const image of result.images) {
    const data = image.dataUrl.includes(',')
      ? image.dataUrl.slice(image.dataUrl.indexOf(',') + 1)
      : image.dataUrl
    content.push({
      type: 'media',
      data,
      mediaType: image.mediaType || 'image/png'
    })
  }
  return { type: 'content' as const, value: content }
}

/**
 * Binds the same `cad-agent-core` tool catalog cad-agent-plugin uses to the
 * writable session prepared for the generation task.
 *
 * `allowNewDrawing` stays off: the host already created a blank writable
 * document (or a headless one), and replacing it mid-run would invalidate the
 * database the DXF is exported from.
 */
export function createRedrawTools(session: CadSession): ToolSet {
  const catalog = createCadToolCatalog(session, {
    allowPreviewCapture: true,
    allowNewDrawing: false
  })
  return Object.fromEntries(
    catalog.map(entry => [
      entry.name,
      tool<unknown, ToolResult>({
        description: entry.description,
        inputSchema: entry.inputSchema as unknown as Schema<unknown>,
        execute: async (input: unknown) => entry.execute(input),
        toModelOutput: (output: ToolResult) => toCadToolModelOutput(output)
      })
    ])
  )
}

/** Options for one headless image-redraw agent run. */
export interface RedrawAgentOptions {
  settings: AcApLlmSettings
  /** Writable drawing the agent draws into. */
  session: CadSession
  /** Data URL of the attached reference image. */
  imageDataUrl: string
  abortSignal?: AbortSignal
}

/** Outcome of the agent loop, used for the generation report. */
export interface RedrawAgentResult {
  /** Final assistant text (status / compare verdict / open items). */
  text: string
  steps: number
  toolCalls: number
}

/**
 * Runs one `cad.redraw` agent round with cad-agent-plugin's system prompt and
 * tools, without a chat UI.
 *
 * The reference image is registered so `cad.redraw.compare` can render the
 * overlay / difference images, and the batch redraw hint replaces the chat's
 * interactive FRAME GATE question (nobody can answer it here). The call
 * resolves only after the validate → draw → inspect → compare loop finished.
 */
export async function runRedrawAgent(
  options: RedrawAgentOptions
): Promise<RedrawAgentResult> {
  const { settings, session, imageDataUrl, abortSignal } = options
  // cad.redraw.compare reads the reference through this viewer-side provider.
  acapSetRedrawReferenceImages(() => [imageDataUrl])
  try {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: RESTORE_INSTRUCTION },
          { type: 'image', image: imageDataUrl }
        ]
      }
    ]
    const prompt = appendImageRedrawHint(messages, {
      batch: true,
      framePreference: 'include'
    })
    const agent = new Agent({
      model: acapLlmCreateModel(settings),
      // No new_drawing tool in this catalog: the host prepared the writable
      // document itself, so the prompt must not advertise a missing tool.
      system: buildCadAgentSystemPrompt('simple', { newDrawing: false }),
      tools: createRedrawTools(session),
      stopWhen: stepCountIs(MAX_RESTORE_AGENT_STEPS)
    })
    // Agent.generate typings omit generateText extras; they are forwarded at
    // runtime (same as cad-agent-plugin's Agent.stream call).
    const result = await agent.generate({
      prompt,
      abortSignal,
      experimental_download: acapLlmSkipDataUrlDownload
    } as Parameters<typeof agent.generate>[0])
    return {
      text: result.text,
      steps: result.steps.length,
      toolCalls: result.steps.reduce(
        (count, step) => count + (step.toolCalls?.length ?? 0),
        0
      )
    }
  } finally {
    acapSetRedrawReferenceImages(undefined)
  }
}
