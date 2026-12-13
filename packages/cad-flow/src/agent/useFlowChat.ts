import { Chat } from '@ai-sdk/vue'
import { shallowRef } from 'vue'

import {
  createFlowAgent,
  createFlowChatTransport,
  type FlowAgentSessionConfig,
  type FlowTaskGuard
} from './createFlowAgent.js'

/**
 * Holds the replaceable AI SDK {@link Chat} session used by the CAD Flow UI.
 *
 * `startTask` arms a one-shot guard for the tool the selected task requires;
 * `askFollowup` opens a plain conversational round. `resetChat` is called when
 * the LLM settings change or the user starts a new conversation.
 */
export function useFlowChat(getConfig: () => FlowAgentSessionConfig) {
  let pendingGuard: FlowTaskGuard | null = null
  const consumeGuard = (): FlowTaskGuard | null => {
    const guard = pendingGuard
    pendingGuard = null
    return guard
  }

  const buildChat = () =>
    new Chat({
      transport: createFlowChatTransport(
        () => createFlowAgent(getConfig().settings, getConfig().runtime),
        getConfig,
        consumeGuard
      )
    })

  const chat = shallowRef(buildChat())

  /** Discards the transcript and rebuilds the agent with the latest settings. */
  const resetChat = () => {
    try {
      chat.value.stop()
    } catch {
      // Ignore stop errors while tearing down a session.
    }
    pendingGuard = null
    chat.value = buildChat()
  }

  /** Sends a task turn and makes sure its required tool is actually called. */
  const startTask = async (text: string, tool: string): Promise<void> => {
    pendingGuard = { tool }
    try {
      await chat.value.sendMessage({ text })
    } catch (error) {
      pendingGuard = null
      throw error
    }
  }

  /** Sends a free-form follow-up question about the current results. */
  const askFollowup = (text: string): Promise<void> =>
    chat.value.sendMessage({ text }).then(() => undefined)

  return { chat, resetChat, startTask, askFollowup }
}
