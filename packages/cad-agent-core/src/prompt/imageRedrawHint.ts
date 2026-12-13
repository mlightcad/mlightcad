/**
 * Reminders appended to the latest user turn when it carries an image.
 *
 * The system prompt already routes image drawing to `cad.redraw`, but models
 * tend to fall back to hand-placed `tx.draw*` calls once the prompt is long.
 * Repeating the rule next to the image, where the model reads it last, makes
 * the routing reliable without changing what the user sees in the chat.
 */

/** Reminder for an interactive chat turn (can ask the FRAME GATE question). */
export const IMAGE_REDRAW_HINT =
  '[System note: an image is attached. If it clearly shows a sheet border / ' +
  'title block (图框) and the user has not yet said whether to include it, reply ' +
  'with ONE short question only (e.g. also redraw the border and title block?) ' +
  'and do NOT call execute_cad_script or cad.redraw.draw in this turn — do not ' +
  'silently omit the frame. After they answer, or if they already stated a ' +
  'preference / the image has no frame: build a cad.redraw spec and run ' +
  'validate → draw → inspect → cad.redraw.compare inside execute_cad_script — ' +
  'not hand-placed tx.draw* calls. Every redraw spec needs a calibration that ' +
  'maps image pixels to CAD (even when entities use CAD coordinates) so compare ' +
  'can register the reference; finish only after redrawCompare is in the tool ' +
  'result, and report its verdict with the status. Pick the profile from the ' +
  'image (general for a dimensioned drawing, visual-trace for sketches or ' +
  'pictures without readable sizes). Ignore this note if the user is only asking ' +
  'a question about the image.]'

/** Frame handling a batch host has already decided for the user. */
export type ImageRedrawFramePreference = 'include' | 'omit'

/**
 * Reminder for a batch (no interactive user) image redraw.
 *
 * Same routing / validate → draw → inspect → compare loop as
 * {@link IMAGE_REDRAW_HINT}, minus the FRAME GATE question: a batch task has
 * nobody to answer it, so the host states the frame preference up front.
 */
export function buildImageRedrawBatchHint(
  framePreference: ImageRedrawFramePreference = 'include'
): string {
  const frame =
    framePreference === 'include'
      ? 'include the sheet border / title block (图框) when visible — do not ' +
        'silently omit the frame'
      : 'omit the sheet border / title block (图框) and draw geometry only'
  return (
    '[System note: an image is attached. This is an automated batch task with ' +
    'NO interactive user: do NOT ask questions and do NOT wait for an answer. ' +
    `The user's frame preference is already stated: ${frame}. ` +
    'Build a cad.redraw spec and run validate → draw → inspect → ' +
    'cad.redraw.compare inside execute_cad_script — not hand-placed tx.draw* ' +
    'calls. Every redraw spec needs a calibration that maps image pixels to CAD ' +
    '(even when entities use CAD coordinates) so compare can register the ' +
    'reference; finish only after redrawCompare is in the tool result, and ' +
    'report its verdict with the status. Pick the profile from the image ' +
    '(general for a dimensioned drawing, visual-trace for sketches or pictures ' +
    'without readable sizes).]'
  )
}

/**
 * Minimal shape shared with the AI SDK's `ModelMessage`. Keeping this
 * structural avoids a model-SDK dependency in `cad-agent-core`.
 */
interface HintMessage {
  role: string
  content?: unknown
}

/** Options for {@link appendImageRedrawHint}. */
export interface ImageRedrawHintOptions {
  /** Batch host: skip the interactive FRAME GATE question. */
  batch?: boolean
  /** Frame preference the batch host already decided; defaults to 'include'. */
  framePreference?: ImageRedrawFramePreference
}

function hasImage(message: HintMessage): boolean {
  if (message.role !== 'user' || !Array.isArray(message.content)) return false
  return message.content.some(
    (part: unknown) =>
      !!part &&
      typeof part === 'object' &&
      ((part as { type?: string }).type === 'image' ||
        ((part as { type?: string }).type === 'file' &&
          typeof (part as { mediaType?: unknown }).mediaType === 'string' &&
          (part as { mediaType: string }).mediaType.startsWith('image/')))
  )
}

/** True when a message already started CAD tools (redraw in progress or done). */
function hasToolActivity(message: HintMessage): boolean {
  if (message.role === 'tool') return true
  if (message.role !== 'assistant' || !Array.isArray(message.content)) {
    return false
  }
  return message.content.some(
    (part: unknown) =>
      !!part &&
      typeof part === 'object' &&
      (part as { type?: string }).type === 'tool-call'
  )
}

/**
 * Whether the latest user turn should receive a redraw hint.
 *
 * Besides an image on that turn, also hint after a text-only FRAME GATE reply
 * while a prior image is still in context and no tools have run yet.
 */
function shouldAppendRedrawHint(
  messages: HintMessage[],
  lastUser: number
): boolean {
  if (hasImage(messages[lastUser])) return true

  let imageUser = -1
  for (let index = lastUser - 1; index >= 0; index--) {
    if (hasImage(messages[index])) {
      imageUser = index
      break
    }
  }
  if (imageUser < 0) return false

  for (let index = imageUser + 1; index < lastUser; index++) {
    if (hasToolActivity(messages[index])) return false
  }
  return true
}

/**
 * Appends a redraw hint to the latest user message when that message includes
 * an image, or when it answers a pending FRAME GATE question for an earlier
 * image that has not yet started drawing. Earlier turns are left untouched so
 * the hint is not repeated for every historical attachment.
 *
 * @param messages - Model messages about to be sent.
 * @param options - Pass `batch: true` for a host with no interactive user.
 * @returns A new array; the input is not mutated.
 */
export function appendImageRedrawHint<T extends HintMessage>(
  messages: T[],
  options: ImageRedrawHintOptions = {}
): T[] {
  let lastUser = -1
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index].role === 'user') {
      lastUser = index
      break
    }
  }
  if (lastUser < 0 || !shouldAppendRedrawHint(messages, lastUser)) {
    return messages
  }
  const hint = options.batch
    ? buildImageRedrawBatchHint(options.framePreference)
    : IMAGE_REDRAW_HINT
  const target = messages[lastUser]
  const content = Array.isArray(target.content) ? target.content : []
  const updated = {
    ...target,
    content: [...content, { type: 'text', text: hint }]
  } as unknown as T
  return messages.map((message, index) =>
    index === lastUser ? updated : message
  )
}
