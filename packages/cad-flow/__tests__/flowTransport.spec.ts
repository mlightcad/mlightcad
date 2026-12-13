import { Chat } from '@ai-sdk/vue'

import { createFlowChatTransport } from '../src/agent/createFlowAgent'

jest.mock('../src/i18n/index.js', () => ({
  flowT: (key: string) => key
}))

jest.mock('@mlightcad/cad-llm-plugin', () => ({
  acapLlmCreateModel: jest.fn(() => ({})),
  acapLlmSkipDataUrlDownload: undefined
}))

jest.mock('../src/agent/flowTools.js', () => ({
  createFlowTools: jest.fn(() => ({}))
}))

jest.mock('../src/agent/flowSystemPrompt.js', () => ({
  buildFlowSystemPrompt: jest.fn(() => 'prompt')
}))

const MESSAGES = [
  {
    id: 'u1',
    role: 'user',
    parts: [{ type: 'text', text: 'Restore this drawing' }]
  }
]

/** An agent whose UI stream never finishes, like a long tool call. */
function stalledAgent() {
  return {
    tools: {},
    stream: () => ({
      toUIMessageStream: () =>
        new ReadableStream({
          start() {
            // Intentionally never closes: only cancellation can end it.
          }
        })
    })
  }
}

function config() {
  return {
    settings: {},
    runtime: {
      getDatabase: async () => null,
      onNarrative: () => undefined,
      reportGeneration: () => undefined
    }
  }
}

function transport(agent: unknown) {
  return createFlowChatTransport(
    () => agent as never,
    () => config() as never,
    () => null
  )
}

async function send(controller: AbortController) {
  const stream = await transport(stalledAgent()).sendMessages({
    messages: MESSAGES,
    abortSignal: controller.signal
  } as never)
  if (!stream) throw new Error('Expected a UI message stream')
  return stream.getReader()
}

describe('cad-flow chat transport abort', () => {
  test('closes the UI stream when Stop aborts the request', async () => {
    const controller = new AbortController()
    const reader = await send(controller)
    const pending = reader.read()

    controller.abort()

    // Regression: Chat.stop() only aborts the AbortController. The in-process
    // stream used to stay open while image restore kept drawing, so the chat
    // never left the streaming state.
    await expect(pending).resolves.toMatchObject({ done: true })
  })

  test('ends the Chat turn when Stop is pressed during a stalled tool call', async () => {
    const chat = new Chat({ transport: transport(stalledAgent()) })
    const turn = chat.sendMessage({ text: 'Restore this drawing' })

    // sendMessage has an await before makeRequest; Stop is only effective
    // once the Chat has entered submitted / streaming (as in the real UI).
    while (chat.status === 'ready') {
      await new Promise(resolve => setTimeout(resolve, 0))
    }
    await chat.stop()

    // Regression: with only the AbortController aborted, the in-process
    // stream stayed open, the status remained `streaming`, and the agent
    // kept talking / drawing after Stop.
    await expect(turn).resolves.toBeUndefined()
    expect(chat.status).toBe('ready')
  })

  test('does not emit guard retries after an abort', async () => {
    const controller = new AbortController()
    const stream = await createFlowChatTransport(
      () => stalledAgent() as never,
      () => config() as never,
      () => ({ tool: 'flow_restore_image' })
    ).sendMessages({
      messages: MESSAGES,
      abortSignal: controller.signal
    } as never)
    const reader = stream!.getReader()
    const pending = reader.read()

    controller.abort()
    await expect(pending).resolves.toMatchObject({ done: true })
    await expect(reader.read()).resolves.toMatchObject({ done: true })
  })
})
