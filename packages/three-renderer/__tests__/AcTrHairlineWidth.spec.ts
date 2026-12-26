import { actrWithHairlineWidth } from '../src/renderer/AcTrHairlineWidth'

const LINES = 1
const TRIANGLES = 4

/** Context whose functions live on the prototype, as in a browser. */
function createContext() {
  const log: string[] = []
  const multiDraw = Object.create({
    multiDrawArraysWEBGL: (mode: number) => log.push(`multi ${mode}`)
  })
  const gl = Object.create({
    VIEWPORT: 0x0ba2,
    LINES,
    LINE_LOOP: 2,
    LINE_STRIP: 3,
    getExtension: () => multiDraw,
    getParameter: () => [0, 0, 100, 50],
    viewport: (...args: number[]) => log.push(`viewport ${args.join(' ')}`),
    drawArrays: (mode: number) => log.push(`draw ${mode}`)
  })
  return { gl: gl as WebGL2RenderingContext, multiDraw, log }
}

describe('actrWithHairlineWidth', () => {
  it('repeats line draws across the width and restores the viewport', () => {
    const { gl, log } = createContext()

    actrWithHairlineWidth(gl, 2, () => {
      gl.viewport(10, 20, 30, 40)
      gl.drawArrays(LINES, 0, 2)
    })

    expect(log).toEqual([
      'viewport 10 20 30 40',
      'viewport 9 20 30 40',
      'draw 1',
      'viewport 10 19 30 40',
      'draw 1',
      'viewport 10 20 30 40',
      'draw 1',
      'viewport 10 20 30 40',
      'viewport 10 20 30 40'
    ])
  })

  it('covers multi-draw and leaves other primitives alone', () => {
    const { gl, multiDraw, log } = createContext()

    actrWithHairlineWidth(gl, 2, () => {
      gl.drawArrays(TRIANGLES, 0, 3)
      multiDraw.multiDrawArraysWEBGL(LINES)
    })

    expect(log.filter(entry => entry === 'draw 4')).toHaveLength(1)
    expect(log.filter(entry => entry === 'multi 1')).toHaveLength(3)
  })

  it('puts the original functions back, also after an error', () => {
    const { gl, multiDraw } = createContext()

    expect(() =>
      actrWithHairlineWidth(gl, 4, () => {
        throw new Error('draw failed')
      })
    ).toThrow('draw failed')
    expect(Object.keys(gl)).toEqual([])
    expect(Object.keys(multiDraw)).toEqual([])
  })

  it('restores the viewport when a line draw throws', () => {
    const { gl, log } = createContext()
    const drawArrays = gl.drawArrays.bind(gl)
    gl.drawArrays = ((mode: number) => {
      drawArrays(mode, 0, 2)
      throw new Error('draw failed')
    }) as typeof gl.drawArrays

    expect(() =>
      actrWithHairlineWidth(gl, 2, () => {
        gl.viewport(10, 20, 30, 40)
        gl.drawArrays(LINES, 0, 2)
      })
    ).toThrow('draw failed')

    expect(log[log.length - 1]).toBe('viewport 10 20 30 40')
  })

  it('draws once when the width is one pixel or less', () => {
    const { gl, log } = createContext()

    actrWithHairlineWidth(gl, 1, () => gl.drawArrays(LINES, 0, 2))

    expect(log).toEqual(['draw 1'])
  })
})
