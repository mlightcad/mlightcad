<template>
  <ml-base-dialog
    v-model:modelValue="visible"
    :title="t('dialog.editBlockDlg.title')"
    :width="480"
    :auto-close="false"
    @open="handleOpen"
    @ok="handleOk"
    @cancel="handleCancel"
  >
    <div class="ml-edit-block-dlg">
      <el-form label-position="top" size="small">
        <el-form-item :label="t('dialog.editBlockDlg.blockToCreateOrEdit')">
          <el-select
            v-model="form.name"
            filterable
            allow-create
            default-first-option
            class="ml-edit-block-dlg__name"
            @change="handleNameChange"
          >
            <el-option
              v-for="name in existingNames"
              :key="name"
              :label="name"
              :value="name"
            />
          </el-select>
        </el-form-item>
      </el-form>

      <div class="ml-edit-block-dlg__body">
        <div class="ml-edit-block-dlg__list">
          <el-scrollbar max-height="220px">
            <button
              v-for="name in existingNames"
              :key="name"
              type="button"
              class="ml-edit-block-dlg__item"
              :class="{
                'is-active': form.name === name
              }"
              @click="selectName(name)"
            >
              {{ name }}
            </button>
          </el-scrollbar>
        </div>
        <div class="ml-edit-block-dlg__preview">
          <img
            v-if="previewUrl"
            :src="previewUrl"
            :alt="form.name"
            class="ml-edit-block-dlg__preview-img"
          />
          <div v-else class="ml-edit-block-dlg__preview-empty">
            {{ t('dialog.editBlockDlg.noPreview') }}
          </div>
          <p class="ml-edit-block-dlg__description">
            {{ description || t('dialog.editBlockDlg.noDescription') }}
          </p>
        </div>
      </div>
    </div>
  </ml-base-dialog>
</template>

<script setup lang="ts">
import {
  acapBlockEditSession,
  AcApBlockPreviewConvertor,
  acapCanBlockEdit,
  AcApDocManager,
  acapListEditableBlockNames
} from '@mlightcad/cad-simple-viewer'
import { ElMessage } from 'element-plus'
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { useDialogManager } from '../../composable'
import MlBaseDialog from '../common/MlBaseDialog.vue'

const { t } = useI18n()
const { getDialogByName } = useDialogManager()

const dialog = computed(() => getDialogByName('EditBlockDefinitionDlg'))
const visible = computed({
  get: () => dialog.value?.visible ?? false,
  set: value => {
    if (dialog.value) dialog.value.visible = value
  }
})

const form = reactive({
  name: ''
})
const existingNames = ref<string[]>([])
const previewUrl = ref<string | undefined>()
const description = ref('')
const previewConvertor = new AcApBlockPreviewConvertor()

function refreshNames() {
  const db = AcApDocManager.instance?.curDocument?.database
  existingNames.value = db ? acapListEditableBlockNames(db) : []
}

function selectName(name: string) {
  form.name = name
  void updatePreviewAndDescription()
}

function handleNameChange() {
  void updatePreviewAndDescription()
}

async function updatePreviewAndDescription() {
  const db = AcApDocManager.instance?.curDocument?.database
  const name = form.name.trim()
  previewUrl.value = undefined
  description.value = ''
  if (!db || !name) return

  const record = db.tables.blockTable.getAt(name)
  if (record) {
    description.value = record.comments ?? ''
  }

  try {
    const url = previewConvertor.capture(name, 128)
    if (form.name.trim() === name) {
      previewUrl.value = url
    }
  } catch {
    previewUrl.value = undefined
  }
}

function handleOpen() {
  refreshNames()
  const preferred = acapBlockEditSession.getPreferredBlockName()
  if (preferred) {
    form.name = preferred
  } else if (!form.name && existingNames.value.length > 0) {
    form.name = existingNames.value[0]
  }
  void updatePreviewAndDescription()
}

function handleCancel() {
  visible.value = false
}

function editBlockErrorMessage(
  reason:
    | 'active'
    | 'missing'
    | 'xref'
    | 'reserved'
    | 'invalid'
    | 'empty'
    | 'locked'
    | 'refedit',
  name: string
) {
  switch (reason) {
    case 'active':
      return t('dialog.editBlockDlg.error.active', { name })
    case 'missing':
      return t('dialog.editBlockDlg.error.missing', { name })
    case 'xref':
      return t('dialog.editBlockDlg.error.xref', { name })
    case 'reserved':
      return t('dialog.editBlockDlg.error.reserved', { name })
    case 'invalid':
      return t('dialog.editBlockDlg.error.invalid', { name })
    case 'empty':
      return t('dialog.editBlockDlg.error.empty', { name })
    case 'locked':
      return t('dialog.editBlockDlg.error.locked', { name })
    case 'refedit':
      return t('dialog.editBlockDlg.error.refedit', { name })
  }
}

async function handleOk() {
  const name = form.name.trim()
  const db = AcApDocManager.instance?.curDocument?.database
  const context = AcApDocManager.instance?.context
  if (!db || !context) return

  const can = acapCanBlockEdit(db, name)
  if (!can.ok) {
    ElMessage.warning(editBlockErrorMessage(can.reason, name))
    return
  }

  const result = acapBlockEditSession.enter(context, { blockName: name })
  if (!result.ok) {
    ElMessage.warning(editBlockErrorMessage(result.reason, name))
    return
  }

  visible.value = false
}

watch(
  () => form.name,
  () => {
    void updatePreviewAndDescription()
  }
)
</script>

<style scoped>
.ml-edit-block-dlg__name {
  width: 100%;
}

.ml-edit-block-dlg__body {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-top: 8px;
}

.ml-edit-block-dlg__list {
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  min-height: 220px;
}

.ml-edit-block-dlg__item {
  display: block;
  width: 100%;
  text-align: left;
  padding: 6px 10px;
  border: 0;
  background: transparent;
  cursor: pointer;
  font: inherit;
  color: inherit;
}

.ml-edit-block-dlg__item:hover,
.ml-edit-block-dlg__item.is-active {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.ml-edit-block-dlg__preview {
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  min-height: 220px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 8px;
  gap: 8px;
}

.ml-edit-block-dlg__preview-img {
  max-width: 100%;
  max-height: 140px;
  object-fit: contain;
}

.ml-edit-block-dlg__preview-empty {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.ml-edit-block-dlg__description {
  margin: 0;
  width: 100%;
  font-size: 12px;
  color: var(--el-text-color-regular);
  text-align: center;
}
</style>
