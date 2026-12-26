<template>
  <el-dialog
    v-model="visible"
    :title="t('main.mainMenu.drawingCache')"
    width="min(900px, 94vw)"
    destroy-on-close
  >
    <p class="ml-drawing-cache__description">
      {{ t('main.mainMenu.drawingCacheDescription') }}
    </p>
    <el-table
      v-if="props.provider?.listEntries"
      v-loading="loading"
      :data="entries"
      :empty-text="t('main.mainMenu.drawingCacheEmpty')"
    >
      <el-table-column
        :label="t('main.mainMenu.drawingCacheDrawing')"
        min-width="170"
      >
        <template #default="{ row }">
          <el-tooltip :content="row.context.sourceSha256">
            <span>
              {{ row.displayName || row.context.sourceSha256.slice(0, 12) }}
            </span>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('main.mainMenu.drawingCacheParser')"
        min-width="190"
      >
        <template #default="{ row }">
          {{ row.context.parserId }} {{ row.context.parserVersion }}
        </template>
      </el-table-column>
      <el-table-column
        :label="t('main.mainMenu.drawingCacheSize')"
        width="110"
      >
        <template #default="{ row }">
          {{ formatCacheSize(row.payloadBytes) }}
        </template>
      </el-table-column>
      <el-table-column
        :label="t('main.mainMenu.drawingCacheDate')"
        min-width="170"
      >
        <template #default="{ row }">
          {{ new Date(row.lastAccessedAt ?? row.createdAt).toLocaleString() }}
        </template>
      </el-table-column>
      <el-table-column
        v-if="props.provider?.delete"
        :label="t('main.mainMenu.drawingCacheActions')"
        width="110"
      >
        <template #default="{ row }">
          <el-button type="danger" link @click="removeEntry(row)">
            {{ t('main.mainMenu.removeCacheEntry') }}
          </el-button>
        </template>
      </el-table-column>
    </el-table>
    <p v-else class="ml-drawing-cache__description">
      {{ t('main.mainMenu.drawingCacheListingUnavailable') }}
    </p>
    <template #footer>
      <el-button
        v-if="props.provider?.clear"
        type="danger"
        :disabled="loading"
        @click="clearEntries"
      >
        {{ t('main.mainMenu.clearDrawingCache') }}
      </el-button>
      <el-button @click="visible = false">
        {{ t('main.mainMenu.close') }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import {
  type AcApParsedModelCacheEntry,
  type AcApParsedModelCacheProvider
} from '@mlightcad/cad-simple-viewer'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  provider?: AcApParsedModelCacheProvider
}>()
const visible = defineModel<boolean>({ required: true })
const { t } = useI18n()
const loading = ref(false)
const entries = ref<AcApParsedModelCacheEntry[]>([])

watch(visible, isVisible => {
  if (isVisible) void refreshEntries()
})

async function refreshEntries() {
  if (!props.provider?.listEntries) {
    entries.value = []
    return
  }
  loading.value = true
  try {
    entries.value = await props.provider.listEntries()
  } catch (error) {
    console.error('Could not list parsed drawing cache entries.', error)
    ElMessage.error(t('main.mainMenu.drawingCacheLoadFailed'))
  } finally {
    loading.value = false
  }
}

async function removeEntry(entry: AcApParsedModelCacheEntry) {
  if (!props.provider?.delete) return
  const confirmed = await confirm(
    t('main.mainMenu.drawingCacheDeleteConfirm', {
      hash: entry.context.sourceSha256.slice(0, 12)
    }),
    t('main.mainMenu.removeCacheEntry')
  )
  if (!confirmed) return

  try {
    await props.provider.delete(entry.context.key)
    ElMessage.success(t('main.mainMenu.drawingCacheEntryRemoved'))
    await refreshEntries()
  } catch (error) {
    console.error('Could not delete parsed drawing cache entry.', error)
    ElMessage.error(t('main.mainMenu.drawingCacheOperationFailed'))
  }
}

async function clearEntries() {
  if (!props.provider?.clear) return
  const confirmed = await confirm(
    t('main.mainMenu.drawingCacheClearConfirm'),
    t('main.mainMenu.clearDrawingCache')
  )
  if (!confirmed) return

  try {
    await props.provider.clear()
    ElMessage.success(t('main.mainMenu.drawingCacheCleared'))
    await refreshEntries()
  } catch (error) {
    console.error('Could not clear parsed drawing cache.', error)
    ElMessage.error(t('main.mainMenu.drawingCacheOperationFailed'))
  }
}

async function confirm(message: string, confirmButtonText: string) {
  try {
    await ElMessageBox.confirm(
      message,
      t('main.mainMenu.drawingCache'),
      {
        confirmButtonText,
        cancelButtonText: t('main.mainMenu.cancel'),
        type: 'warning'
      }
    )
    return true
  } catch (error) {
    if (error === 'cancel' || error === 'close') return false
    console.error('Could not show parsed drawing cache confirmation.', error)
    ElMessage.error(t('main.mainMenu.drawingCacheOperationFailed'))
    return false
  }
}

function formatCacheSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
</script>

<style scoped>
.ml-drawing-cache__description {
  margin: 0 0 12px;
  color: var(--el-text-color-regular);
}
</style>
