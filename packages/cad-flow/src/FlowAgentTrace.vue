<script setup lang="ts">
import type { UIMessage } from 'ai'
import { computed, ref } from 'vue'

import { flowT } from './i18n/index.js'

/**
 * Renders the agent's reasoning-and-acting loop: reasoning parts, text parts
 * and every tool call with its input / output, streaming as the AI SDK Chat
 * updates its message list.
 */
const props = defineProps<{
  messages: UIMessage[]
  error: Error | undefined
  busy: boolean
}>()

const expanded = ref(new Set<string>())

function toggle(key: string): void {
  const next = new Set(expanded.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expanded.value = next
}

function isOpen(key: string): boolean {
  return expanded.value.has(key)
}

function partText(message: UIMessage): string {
  return (message.parts ?? [])
    .filter(part => part?.type === 'text')
    .map(part => (part.type === 'text' ? String(part.text ?? '') : ''))
    .join('')
}

function reasoningText(message: UIMessage): string {
  return (message.parts ?? [])
    .filter(part => part?.type === 'reasoning')
    .map(part => (part.type === 'reasoning' ? String(part.text ?? '') : ''))
    .join('')
}

interface ToolCallView {
  name: string
  state: string
  input: unknown
  output: unknown
}

function toolParts(message: UIMessage): ToolCallView[] {
  return (message.parts ?? []).flatMap(part => {
    if (typeof part?.type !== 'string' || !part.type.startsWith('tool-')) {
      return []
    }
    const record = part as unknown as Record<string, unknown>
    return [
      {
        name: part.type.slice('tool-'.length),
        state: typeof record.state === 'string' ? record.state : '',
        input: record.input,
        output: record.output
      }
    ]
  })
}

const steps = computed(() =>
  props.messages.reduce(
    (total, message) => total + toolParts(message).length,
    0
  )
)

const statusLabel = computed(() =>
  props.busy
    ? steps.value
      ? flowT('agentRunning')
      : flowT('agentThinking')
    : flowT('agentDone')
)

function pretty(value: unknown): string {
  if (value === undefined) return ''
  try {
    const text = JSON.stringify(value, null, 2)
    if (!text) return String(value)
    return text.length > 1200 ? `${text.slice(0, 1200)}…` : text
  } catch {
    return String(value)
  }
}
</script>

<template>
  <section class="flow-trace">
    <header class="flow-trace-head">
      <div>
        <h2>{{ flowT('agentTrace') }}</h2>
        <span class="flow-trace-meta">
          {{ steps }} {{ flowT('agentSteps') }} · {{ statusLabel }}
        </span>
      </div>
    </header>

    <p v-if="error" class="flow-trace-error">
      {{ flowT('agentErrorPrefix') }}{{ error.message }}
    </p>
    <p v-else-if="!messages.length" class="flow-trace-empty">
      {{ flowT('agentTraceEmpty') }}
    </p>

    <div v-else class="flow-trace-list">
      <div
        v-for="message in messages"
        :key="message.id"
        :class="['flow-trace-msg', `flow-trace-${message.role}`]"
      >
        <div class="flow-trace-role">
          {{
            message.role === 'user'
              ? flowT('agentUser')
              : flowT('agentAssistant')
          }}
        </div>

        <div v-if="reasoningText(message)" class="flow-trace-reasoning">
          <button
            type="button"
            class="flow-trace-toggle"
            @click="toggle(`reasoning-${message.id}`)"
          >
            {{ flowT('agentThinking') }}
          </button>
          <pre v-if="isOpen(`reasoning-${message.id}`)">{{
            reasoningText(message)
          }}</pre>
        </div>

        <p v-if="partText(message)" class="flow-trace-text">
          {{ partText(message) }}
        </p>

        <div
          v-for="(tool, index) in toolParts(message)"
          :key="`${message.id}-tool-${index}`"
          class="flow-trace-tool"
        >
          <button
            type="button"
            class="flow-trace-tool-head"
            @click="toggle(`tool-${message.id}-${index}`)"
          >
            <span>{{ flowT('agentTool') }}: {{ tool.name }}</span>
            <span v-if="tool.state" class="flow-trace-tool-state">
              {{ tool.state }}
            </span>
          </button>
          <div
            v-if="isOpen(`tool-${message.id}-${index}`)"
            class="flow-trace-tool-body"
          >
            <div v-if="tool.input !== undefined">
              <strong>{{ flowT('agentInput') }}</strong>
              <pre>{{ pretty(tool.input) }}</pre>
            </div>
            <div v-if="tool.output !== undefined">
              <strong>{{ flowT('agentOutput') }}</strong>
              <pre>{{ pretty(tool.output) }}</pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
