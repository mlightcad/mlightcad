/**
 * Image redraw hint.
 *
 * Shared through `@mlightcad/cad-agent-core`: interactive chat uses the
 * FRAME GATE variant, batch hosts (cad-flow) opt into the no-questions one.
 */
export {
  appendImageRedrawHint,
  buildImageRedrawBatchHint,
  IMAGE_REDRAW_HINT
} from '@mlightcad/cad-agent-core'
