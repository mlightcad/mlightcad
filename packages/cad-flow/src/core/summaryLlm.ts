import {
  acapLlmCreateModel,
  acapLlmLoadConfig,
  acapLlmResolveActiveSettings
} from '@mlightcad/cad-llm-plugin'
import { type AcApLocale } from '@mlightcad/cad-simple-viewer'
import { generateText } from 'ai'

import type { DrawingSummaryDoc } from './summary.js'

const SYSTEM_PROMPT = `You are an expert CAD drawing analyst. You receive structured
facts extracted from a DWG / DXF drawing and write a concise, human-readable
drawing summary in the user's language.

Your summary must cover, in natural sentences:
1. a one-line statement of what the drawing is;
2. title-block identity (drawing number, name, revision, date, scale);
3. content scope (frames, sheets, dimensions);
4. list / BOM clues when present;
5. missing fields and items that still need confirmation.

Rules:
- Use ONLY the facts supplied. Never invent a value or a conclusion that is
  not supported by the facts.
- If a field is missing or unknown, say so explicitly instead of guessing.
- Use plain text, no markdown headings, no bullet markers, no code fences.
- Keep it focused: at most about 150 words.`

const LANGUAGE_NAMES: Record<AcApLocale, string> = {
  en: 'English',
  zh: 'Simplified Chinese',
  ja: 'Japanese',
  ko: 'Korean',
  tr: 'Turkish',
  cs: 'Czech',
  ar: 'Arabic'
}

export interface SummaryNarrativeInput {
  /** Deterministic facts produced by `summarizeDrawing`. */
  facts: DrawingSummaryDoc
  /** Optional extra instruction typed into the prompt box. */
  instruction?: string
  /** Locale used for the generated prose. */
  locale: AcApLocale
}

/** Strips trace-only fields so the model sees just the meaningful facts. */
function compactFacts(doc: DrawingSummaryDoc): unknown {
  return {
    file: doc.file,
    profile: doc.profileLabel,
    convention: doc.convention,
    oneLiner: doc.oneLiner,
    frames: doc.frames.map(frame => ({
      frame: frame.frame,
      paper: frame.paper,
      orientation: frame.orientation,
      scale: frame.scale,
      identity: Object.fromEntries(
        Object.entries(frame.identity).map(([key, value]) => [key, value.value])
      ),
      missing: frame.missing
    })),
    content: doc.content,
    lists: doc.lists?.map(list => ({
      table: list.table,
      frame: list.frame,
      rows: list.rows,
      columns: list.columns,
      sample: list.sample
    })),
    risks: doc.risks
      ? {
          missingFields: doc.risks.missingFields,
          pendingTexts: doc.risks.pendingTexts.map(item => item.text),
          normKeywords: doc.risks.normKeywords
        }
      : undefined,
    health: doc.health
  }
}

/**
 * Generates a natural-language drawing summary with the configured LLM,
 * grounded strictly in the facts extracted by the deterministic pipeline.
 */
export async function generateSummaryNarrative(
  input: SummaryNarrativeInput
): Promise<string> {
  const config = await acapLlmLoadConfig()
  const settings = acapLlmResolveActiveSettings(config)
  if (!settings.apiKey) throw new Error('LLM is not configured')

  const language = LANGUAGE_NAMES[input.locale] ?? 'English'
  const parts = [
    `Write the summary in ${language}.`,
    input.instruction?.trim()
      ? `Additional user instruction: ${input.instruction.trim()}`
      : '',
    'Extracted drawing facts (JSON):',
    JSON.stringify(compactFacts(input.facts))
  ].filter(Boolean)

  const { text } = await generateText({
    model: acapLlmCreateModel(settings),
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: parts.join('\n') }]
  })
  return text.trim()
}
