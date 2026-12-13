/** Stages of the image-to-drawing generation shown in the right-hand panel. */
export type FlowGenerationPhase =
  | 'preparing'
  | 'vision'
  | 'drawing'
  | 'done'
  | 'error'

/**
 * Live generation state published by the restore tool and rendered as a
 * progress strip. `entityCount` grows as `entityAppended` events arrive, so
 * the number matches the entities appearing on the viewer canvas.
 */
export interface FlowGenerationState {
  phase: FlowGenerationPhase
  entityCount: number
  /** Total number of spec entities to draw, used for the progress bar. */
  total?: number
  /** Failure reason for the `error` phase. */
  detail?: string
  /** Name of the attachment currently being restored (multi-file batches). */
  fileName?: string
}

/** Callback used by the generation pipeline to publish its progress. */
export type FlowGenerationReporter = (state: FlowGenerationState) => void
