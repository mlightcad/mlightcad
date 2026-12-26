type DrawCall = (mode: number, ...args: unknown[]) => void

/**
 * Runs `draw` with every `GL_LINES`-type primitive drawn `width` pixels wide.
 *
 * WebGL rasterizes these lines 1px wide whatever `gl.lineWidth` says, so an
 * image much larger than the screen shows them proportionally thinner. Each
 * line draw call is repeated with the viewport shifted by one pixel at a time;
 * draw order, clipping and shaders stay as they are.
 *
 * @param gl - Context that `draw` renders with
 * @param width - Line width in pixels of the current render target
 * @param draw - Synchronous drawing code
 */
export function actrWithHairlineWidth(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
  width: number,
  draw: () => void
): void {
  const size = Math.round(width)
  if (!(size > 1)) {
    draw()
    return
  }

  const offsets: Array<[number, number]> = []
  for (let i = 0; i < size; i++) {
    const shift = i - Math.floor(size / 2)
    offsets.push([shift, 0])
    if (shift !== 0) offsets.push([0, shift])
  }

  const context = gl as unknown as Record<string, DrawCall>
  const multiDraw = gl.getExtension('WEBGL_multi_draw') as unknown as Record<
    string,
    DrawCall
  > | null
  const setViewport = gl.viewport.bind(gl)
  let [x, y, w, h] = gl.getParameter(gl.VIEWPORT) as [
    number,
    number,
    number,
    number
  ]

  const restores: Array<() => void> = []
  const override = (
    target: Record<string, DrawCall>,
    name: string,
    replace: (original: DrawCall) => DrawCall
  ) => {
    const original = target[name]
    if (typeof original !== 'function') return
    const isOwn = Object.prototype.hasOwnProperty.call(target, name)
    target[name] = replace(original.bind(target))
    restores.push(() => {
      if (isOwn) target[name] = original
      else delete target[name]
    })
  }
  const repeatLines =
    (original: DrawCall): DrawCall =>
    (mode, ...args) => {
      if (
        mode !== gl.LINES &&
        mode !== gl.LINE_STRIP &&
        mode !== gl.LINE_LOOP
      ) {
        original(mode, ...args)
        return
      }
      for (const [dx, dy] of offsets) {
        setViewport(x + dx, y + dy, w, h)
        original(mode, ...args)
      }
      setViewport(x, y, w, h)
    }

  try {
    override(context, 'viewport', () => (...viewport: unknown[]) => {
      ;[x, y, w, h] = viewport as [number, number, number, number]
      setViewport(x, y, w, h)
    })
    for (const name of [
      'drawArrays',
      'drawElements',
      'drawArraysInstanced',
      'drawElementsInstanced'
    ]) {
      override(context, name, repeatLines)
    }
    if (multiDraw) {
      override(multiDraw, 'multiDrawArraysWEBGL', repeatLines)
      override(multiDraw, 'multiDrawElementsWEBGL', repeatLines)
    }
    draw()
  } finally {
    // A throw mid-repeat leaves the GL viewport shifted. three.js skips
    // gl.viewport when its cache already matches, so restore before returning.
    setViewport(x, y, w, h)
    for (const restore of restores) restore()
  }
}
