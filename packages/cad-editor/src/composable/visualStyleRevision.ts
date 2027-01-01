import { ref } from 'vue'

/**
 * Bumped when the active viewport visual style changes so the View ribbon
 * gallery selection stays in sync.
 */
export const visualStyleRevision = ref(0)

export function bumpVisualStyleRevision() {
  visualStyleRevision.value++
}