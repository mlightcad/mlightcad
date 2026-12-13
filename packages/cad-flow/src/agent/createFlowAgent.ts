import {
  acapLlmCreateModel,
  type AcApLlmSettings,
  acapLlmSkipDataUrlDownload
} from '@mlightcad/cad-llm-plugin'
import {
  type ChatTransport,
  convertToModelMessages,
  Experimental_Agent as Agent,
  generateId,
  type InferUIMessageChunk,
  stepCountIs,
  type UIMessage,
  validateUIMessages
} from 'ai'

import { flowT } from '../i18n/index.js'
import type { FlowAgentRuntime } from './flowAgentRuntime.js'
import { buildFlowSystemPrompt } from './flowSystemPrompt.js'
import { createFlowTools } from './flowTools.js'

/**
 * Max model <-> tool steps in one agent round. A task normally needs a few
 * inspection scripts, one task tool, and a couple of follow-up checks.
 */
export const MAX_FLOW_AGENT_STEPS = 24

/**
 * Max agent rounds in one user turn when a task tool is still missing.
 * Mirrors the verification loop in `cad-agent-plugin`: a text-only reply does
 * not silently end the turn, the agent is nudged to act and try again.
 */
export const MAX_TASK_ROUNDS = 3

/** Settings plus live app state used to build one agent session. */
export interface FlowAgentSessionConfig {
  settings: AcApLlmSettings
  runtime: FlowAgentRuntime
}

/** One-shot marker: the tool that must be called before this turn is done. */
export interface FlowTaskGuard {
  tool: string
}

/**
 * Builds the Vercel AI SDK agent for CAD Flow.
 *
 * `stopWhen: stepCountIs(...)` is what turns a single request into a real
 * reasoning-and-acting loop: the model can call a tool, read its result, and
 * decide the next step until the task is finished or the step budget runs out.
 */
export function createFlowAgent(
  settings: AcApLlmSettings,
  runtime: FlowAgentRuntime
) {
  return new Agent({
    model: acapLlmCreateModel(settings),
    system: buildFlowSystemPrompt(runtime.getLocale()),
    tools: createFlowTools(runtime),
    stopWhen: stepCountIs(MAX_FLOW_AGENT_STEPS)
  })
}

/** Concrete agent type (the AI SDK `Agent` class is generic). */
type FlowAgent = ReturnType<typeof createFlowAgent>

type ChunkWriter = (chunk: InferUIMessageChunk<UIMessage>) => void

/** Appends a text part to the assistant message currently being streamed. */
function appendAssistantText(write: ChunkWriter, text: string): void {
  const id = generateId()
  write({ type: 'text-start', id })
  write({ type: 'text-delta', id, delta: text })
  write({ type: 'text-end', id })
}

/** Concatenates the text parts of the last assistant message. */
function lastAssistantText(messages: UIMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!
    if (message.role !== 'assistant') continue
    const text = (message.parts ?? [])
      .filter(part => part?.type === 'text')
      .map(part => (part.type === 'text' ? String(part.text ?? '') : ''))
      .join('')
    if (text.trim()) return text.trim()
  }
  return ''
}

/** Counts tool-call parts of one name in a transcript. */
function countToolCalls(messages: UIMessage[], name: string): number {
  let count = 0
  for (const message of messages) {
    for (const part of message.parts ?? []) {
      if (typeof part?.type === 'string' && part.type === `tool-${name}`) {
        count += 1
      }
    }
  }
  return count
}

/** True when the user pressed Stop or the SDK surfaced an abort error. */
function wasAborted(
  abortSignal: AbortSignal | undefined,
  error?: unknown
): boolean {
  if (abortSignal?.aborted) return true
  return error instanceof Error && error.name === 'AbortError'
}

/** Builds the nudge sent when the agent answered without running its task. */
function buildRetryInstruction(tool: string): string {
  return [
    `You have NOT called ${tool} yet, so the selected task is unfinished.`,
    'In this turn you MUST call that tool (plus any inspection scripts you',
    'still need), read every tool result, and only then write the final',
    'answer. Do not reply with text alone.'
  ].join(' ')
}

/** Streams one agent round and returns the completed transcript. */
async function streamFlowRound(options: {
  agent: FlowAgent
  workingMessages: UIMessage[]
  abortSignal: AbortSignal | undefined
  write: ChunkWriter
  runtime: FlowAgentRuntime
}): Promise<UIMessage[]> {
  const { agent, workingMessages, abortSignal, write, runtime } = options
  const modelMessages = await convertToModelMessages(workingMessages, {
    tools: agent.tools,
    // A cut-off tool call must not poison the next round's prompt.
    ignoreIncompleteToolCalls: true
  })

  // Agent.stream typings omit streamText extras; options are forwarded at runtime.
  const result = agent.stream({
    prompt: modelMessages,
    abortSignal,
    experimental_download: acapLlmSkipDataUrlDownload
  } as Parameters<FlowAgent['stream']>[0])

  let finishedMessages = workingMessages
  const uiStream = result.toUIMessageStream({
    originalMessages: workingMessages,
    onFinish: ({ messages }) => {
      finishedMessages = messages
      const text = lastAssistantText(messages)
      if (text) runtime.onNarrative(text)
    },
    onError: error => (error instanceof Error ? error.message : String(error))
  })

  // `agent.stream` waits for an in-flight tool `execute` before its own abort
  // handling kicks in, so a long tool call (e.g. image restore) used to keep
  // the UI stream alive after Stop. Cancelling this reader breaks out of that
  // wait immediately; the tool itself is cancelled via `options.abortSignal`.
  const reader = uiStream.getReader()
  const onAbort = () => {
    void reader.cancel().catch(() => undefined)
  }
  abortSignal?.addEventListener('abort', onAbort, { once: true })
  if (abortSignal?.aborted) onAbort()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done || abortSignal?.aborted) break
      write(value)
    }
  } finally {
    abortSignal?.removeEventListener('abort', onAbort)
    reader.releaseLock()
  }
  return finishedMessages
}

/**
 * Creates an in-process {@link ChatTransport} (no HTTP server), mirroring
 * `cad-agent-plugin`'s `createAgentChatTransport`.
 *
 * For a task turn, a guard loop checks whether the required `flow_*` tool
 * actually ran. If the model only produced prose, a feedback user message is
 * appended and another agent round is streamed, so a task never "ends at once"
 * without acting. Follow-up questions have no guard and run a single round.
 */
export function createFlowChatTransport(
  getAgent: () => FlowAgent,
  getConfig: () => FlowAgentSessionConfig,
  consumeGuard: () => FlowTaskGuard | null
): ChatTransport<UIMessage> {
  return {
    sendMessages: async ({ messages, abortSignal }) => {
      const agent = getAgent()
      // `tools` is intentionally omitted: the AI SDK validates message shape,
      // while tool input schemas are checked by the agent's own tool loop.
      const validatedMessages = await validateUIMessages({ messages })
      const guard = consumeGuard()

      return new ReadableStream<InferUIMessageChunk<UIMessage>>({
        async start(controller) {
          let closed = false
          const close = () => {
            if (closed) return
            closed = true
            controller.close()
          }
          // `Chat.stop()` only aborts the request's AbortController. With an
          // in-process transport nothing else closes this stream, so the Chat
          // stayed in `streaming` until a long tool call finished on its own.
          const onAbort = () => close()
          abortSignal?.addEventListener('abort', onAbort, { once: true })
          if (abortSignal?.aborted) close()
          const write: ChunkWriter = chunk => {
            if (!closed && !abortSignal?.aborted) controller.enqueue(chunk)
          }
          const config = getConfig()

          try {
            // Make sure the drawing is open before the first inspection script.
            try {
              await config.runtime.getDatabase()
            } catch {
              // Tools report attachment / parse errors themselves.
            }

            let workingMessages = validatedMessages
            const rounds = guard ? MAX_TASK_ROUNDS : 1

            for (let round = 0; round < rounds; round++) {
              const before = workingMessages
              workingMessages = await streamFlowRound({
                agent,
                workingMessages: before,
                abortSignal,
                write,
                runtime: config.runtime
              })

              if (abortSignal?.aborted) break
              if (!guard) break
              // A closed controller means Stop was pressed; do not enqueue
              // retries or guard messages into a finished response.
              if (closed) break

              const ranTaskTool =
                countToolCalls(workingMessages, guard.tool) >
                countToolCalls(before, guard.tool)
              if (ranTaskTool) break

              if (round === rounds - 1) {
                appendAssistantText(write, `\n${flowT('agentTaskRequired')}`)
                break
              }

              appendAssistantText(write, `\n${flowT('agentRetry')}`)
              workingMessages = [
                ...workingMessages,
                {
                  id: generateId(),
                  role: 'user',
                  parts: [
                    {
                      type: 'text',
                      text: buildRetryInstruction(guard.tool)
                    }
                  ]
                }
              ]
            }
          } catch (error) {
            if (wasAborted(abortSignal, error) || closed) return
            controller.enqueue({
              type: 'error',
              errorText: error instanceof Error ? error.message : String(error)
            })
          } finally {
            abortSignal?.removeEventListener('abort', onAbort)
            close()
          }
        }
      })
    },
    reconnectToStream: async () => null
  }
}
