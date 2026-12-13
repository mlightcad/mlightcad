import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  type Ref,
  ref
} from 'vue'

/** Default share of the body taken by the drawing panel, in percent. */
const DEFAULT_VIEWER_WIDTH = 46
/** Smallest usable widths, in px, of the two sides of the splitter. */
const MIN_CONTENT_WIDTH = 320
const MIN_VIEWER_WIDTH = 240

/**
 * Owns the geometry of the split chat / drawing-panel layout: the draggable
 * divider, its keyboard equivalents and the in-app fullscreen toggle.
 *
 * `onResize` is the viewer re-sync hook; pointer moves coalesce into one
 * animation frame so dragging does not flood the renderer.
 */
export function useFlowViewerLayout(
  flowBody: Ref<HTMLElement | null>,
  onResize: () => void
) {
  /** Percent of the body width occupied by the right-hand drawing panel. */
  const viewerWidth = ref(DEFAULT_VIEWER_WIDTH)
  /** Fullscreen here means the panel covers the whole browser content area. */
  const viewerFullscreen = ref(false)
  const draggingDivider = ref(false)
  let dividerPointerId: number | null = null
  let resizeFrame = 0

  const viewerStyle = computed(() =>
    viewerFullscreen.value ? undefined : { flexBasis: `${viewerWidth.value}%` }
  )

  /** Keeps both sides wide enough to stay usable at any window size. */
  function clampViewerWidth(percent: number): number {
    const bodyWidth = flowBody.value?.getBoundingClientRect().width ?? 0
    if (!bodyWidth) return percent
    const min = (MIN_VIEWER_WIDTH / bodyWidth) * 100
    const max = Math.max(min, 100 - (MIN_CONTENT_WIDTH / bodyWidth) * 100)
    return Math.min(Math.max(percent, min), max)
  }

  /** Coalesces the viewer re-sync into one animation frame while dragging. */
  function scheduleViewResize(): void {
    if (resizeFrame) return
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0
      onResize()
    })
  }

  function onDividerPointerDown(event: PointerEvent): void {
    const divider = event.currentTarget as HTMLElement
    dividerPointerId = event.pointerId
    divider.setPointerCapture(event.pointerId)
    draggingDivider.value = true
    event.preventDefault()
  }

  function onDividerPointerMove(event: PointerEvent): void {
    if (!draggingDivider.value || event.pointerId !== dividerPointerId) return
    const rect = flowBody.value?.getBoundingClientRect()
    if (!rect?.width) return
    viewerWidth.value = clampViewerWidth(
      ((rect.right - event.clientX) / rect.width) * 100
    )
    scheduleViewResize()
  }

  function onDividerPointerUp(event: PointerEvent): void {
    if (event.pointerId !== dividerPointerId) return
    const divider = event.currentTarget as HTMLElement
    if (divider.hasPointerCapture(event.pointerId)) {
      divider.releasePointerCapture(event.pointerId)
    }
    dividerPointerId = null
    draggingDivider.value = false
    scheduleViewResize()
  }

  /** Arrow keys move the splitter for keyboard users. */
  function onDividerKeydown(event: KeyboardEvent): void {
    const step = event.shiftKey ? 10 : 2
    if (event.key === 'ArrowLeft') {
      viewerWidth.value = clampViewerWidth(viewerWidth.value + step)
    } else if (event.key === 'ArrowRight') {
      viewerWidth.value = clampViewerWidth(viewerWidth.value - step)
    } else if (event.key === 'Home') {
      viewerWidth.value = clampViewerWidth(DEFAULT_VIEWER_WIDTH)
    } else {
      return
    }
    event.preventDefault()
    scheduleViewResize()
  }

  function toggleViewerFullscreen(): void {
    viewerFullscreen.value = !viewerFullscreen.value
    void nextTick(scheduleViewResize)
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && viewerFullscreen.value) {
      viewerFullscreen.value = false
    }
  }

  onMounted(() => window.addEventListener('keydown', onWindowKeydown))
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onWindowKeydown)
    if (resizeFrame) cancelAnimationFrame(resizeFrame)
  })

  return {
    viewerWidth,
    viewerFullscreen,
    draggingDivider,
    viewerStyle,
    scheduleViewResize,
    onDividerPointerDown,
    onDividerPointerMove,
    onDividerPointerUp,
    onDividerKeydown,
    toggleViewerFullscreen
  }
}
