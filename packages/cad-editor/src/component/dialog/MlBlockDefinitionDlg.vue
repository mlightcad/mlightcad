<template>
  <ml-base-dialog
    v-model:modelValue="visible"
    :title="t('dialog.blockDlg.title')"
    :width="560"
    :auto-close="false"
    @open="handleOpen"
    @ok="handleOk"
    @cancel="handleCancel"
  >
    <div class="ml-block-dlg">
      <el-form label-position="left" label-width="72px" size="small">
        <el-form-item :label="t('dialog.blockDlg.name')">
          <el-select
            v-model="form.name"
            filterable
            allow-create
            default-first-option
            class="ml-block-dlg__name"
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

      <div class="ml-block-dlg__row">
        <ml-fieldset-group
          :title="t('dialog.blockDlg.basePoint')"
          class="ml-block-dlg__pane"
        >
          <el-checkbox v-model="form.baseOnScreen">
            {{ t('dialog.blockDlg.specifyOnScreen') }}
          </el-checkbox>
          <el-button
            size="small"
            :disabled="form.baseOnScreen || isPicking"
            @click="pickBasePoint"
          >
            {{ t('dialog.blockDlg.pickPoint') }}
          </el-button>
          <el-form
            label-position="left"
            label-width="24px"
            size="small"
            class="ml-block-dlg__xyz"
            :disabled="form.baseOnScreen"
          >
            <el-form-item label="X">
              <el-input-number
                v-model="form.x"
                :controls="false"
                class="ml-block-dlg__coord"
              />
            </el-form-item>
            <el-form-item label="Y">
              <el-input-number
                v-model="form.y"
                :controls="false"
                class="ml-block-dlg__coord"
              />
            </el-form-item>
            <el-form-item label="Z">
              <el-input-number
                v-model="form.z"
                :controls="false"
                class="ml-block-dlg__coord"
              />
            </el-form-item>
          </el-form>
        </ml-fieldset-group>

        <ml-fieldset-group
          :title="t('dialog.blockDlg.objects')"
          class="ml-block-dlg__pane"
        >
          <el-checkbox v-model="form.objectsOnScreen">
            {{ t('dialog.blockDlg.specifyOnScreen') }}
          </el-checkbox>
          <el-button
            size="small"
            :disabled="form.objectsOnScreen || isPicking"
            @click="selectObjects"
          >
            {{ t('dialog.blockDlg.selectObjects') }}
          </el-button>
          <el-radio-group
            v-model="form.retention"
            class="ml-block-dlg__retention"
          >
            <el-radio value="retain">
              {{ t('dialog.blockDlg.retain') }}
            </el-radio>
            <el-radio value="convert">
              {{ t('dialog.blockDlg.convert') }}
            </el-radio>
            <el-radio value="delete">
              {{ t('dialog.blockDlg.delete') }}
            </el-radio>
          </el-radio-group>
          <div class="ml-block-dlg__status">
            {{ objectsStatus }}
          </div>
        </ml-fieldset-group>

        <ml-fieldset-group
          :title="t('dialog.blockDlg.behavior')"
          class="ml-block-dlg__pane"
        >
          <el-checkbox v-model="form.annotative">
            {{ t('dialog.blockDlg.annotative') }}
          </el-checkbox>
          <el-checkbox v-model="form.scaleUniformly">
            {{ t('dialog.blockDlg.scaleUniformly') }}
          </el-checkbox>
          <el-checkbox v-model="form.allowExploding">
            {{ t('dialog.blockDlg.allowExploding') }}
          </el-checkbox>
        </ml-fieldset-group>
      </div>

      <div class="ml-block-dlg__row ml-block-dlg__row--bottom">
        <ml-fieldset-group
          :title="t('dialog.blockDlg.settings')"
          class="ml-block-dlg__pane"
        >
          <el-form label-position="top" size="small">
            <el-form-item :label="t('dialog.blockDlg.blockUnit')">
              <el-select v-model="form.blockUnit" class="ml-block-dlg__units">
                <el-option
                  v-for="unit in unitOptions"
                  :key="unit.value"
                  :label="unit.label"
                  :value="unit.value"
                />
              </el-select>
            </el-form-item>
          </el-form>
        </ml-fieldset-group>

        <ml-fieldset-group
          :title="t('dialog.blockDlg.description')"
          class="ml-block-dlg__pane ml-block-dlg__pane--grow"
        >
          <el-input
            v-model="form.description"
            type="textarea"
            :rows="4"
            resize="none"
          />
        </ml-fieldset-group>
      </div>
    </div>
  </ml-base-dialog>
</template>

<script setup lang="ts">
import {
  type AcApBlockRetention,
  acapDefineBlock,
  AcApDocManager,
  acapFindLayoutInsertsDependingOnBlock,
  AcApI18n,
  acapRunDatabaseEdit,
  acapValidateBlockName,
  AcEdPromptPointOptions,
  AcEdPromptSelectionOptions,
  AcEdPromptStatus,
  excludeLockedLayerIds
} from '@mlightcad/cad-simple-viewer'
import {
  AcDbBlockScaling,
  AcDbBlockTableRecord,
  AcDbUnitsValue,
  AcGePoint3d
} from '@mlightcad/data-model'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, nextTick, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { useDialogManager } from '../../composable'
import MlBaseDialog from '../common/MlBaseDialog.vue'
import MlFieldsetGroup from '../common/MlFieldsetGroup.vue'

const { t } = useI18n()
const { getDialogByName, toggleDialog } = useDialogManager()

const visible = computed({
  get: () => getDialogByName('BlockDefinitionDlg')?.visible ?? false,
  set: (value: boolean) => toggleDialog('BlockDefinitionDlg', value)
})

interface BlockFormState {
  name: string
  baseOnScreen: boolean
  objectsOnScreen: boolean
  x: number
  y: number
  z: number
  retention: AcApBlockRetention
  objectIds: string[]
  annotative: boolean
  scaleUniformly: boolean
  allowExploding: boolean
  blockUnit: AcDbUnitsValue
  description: string
}

function createDefaultForm(): BlockFormState {
  const db = AcApDocManager.instance?.curDocument?.database
  return {
    name: '',
    baseOnScreen: false,
    objectsOnScreen: false,
    x: 0,
    y: 0,
    z: 0,
    retention: 'convert',
    objectIds: [],
    annotative: false,
    scaleUniformly: true,
    allowExploding: true,
    blockUnit: (db?.insunits as AcDbUnitsValue) ?? AcDbUnitsValue.Inches,
    description: ''
  }
}

const form = reactive<BlockFormState>(createDefaultForm())
const existingNames = ref<string[]>([])
const isPicking = ref(false)
const preserveFormOnOpen = ref(false)

function insertionUnitLabel(value: AcDbUnitsValue): string {
  switch (value) {
    case AcDbUnitsValue.Undefined:
      return t('dialog.drawingUnitsDlg.insUnits._0')
    case AcDbUnitsValue.Inches:
      return t('dialog.drawingUnitsDlg.insUnits._1')
    case AcDbUnitsValue.Feet:
      return t('dialog.drawingUnitsDlg.insUnits._2')
    case AcDbUnitsValue.Miles:
      return t('dialog.drawingUnitsDlg.insUnits._3')
    case AcDbUnitsValue.Millimeters:
      return t('dialog.drawingUnitsDlg.insUnits._4')
    case AcDbUnitsValue.Centimeters:
      return t('dialog.drawingUnitsDlg.insUnits._5')
    case AcDbUnitsValue.Meters:
      return t('dialog.drawingUnitsDlg.insUnits._6')
    case AcDbUnitsValue.Kilometers:
      return t('dialog.drawingUnitsDlg.insUnits._7')
    case AcDbUnitsValue.Microinches:
      return t('dialog.drawingUnitsDlg.insUnits._8')
    case AcDbUnitsValue.Mils:
      return t('dialog.drawingUnitsDlg.insUnits._9')
    case AcDbUnitsValue.Yards:
      return t('dialog.drawingUnitsDlg.insUnits._10')
    case AcDbUnitsValue.Angstroms:
      return t('dialog.drawingUnitsDlg.insUnits._11')
    case AcDbUnitsValue.Nanometers:
      return t('dialog.drawingUnitsDlg.insUnits._12')
    case AcDbUnitsValue.Microns:
      return t('dialog.drawingUnitsDlg.insUnits._13')
    case AcDbUnitsValue.Decimeters:
      return t('dialog.drawingUnitsDlg.insUnits._14')
    case AcDbUnitsValue.Dekameters:
      return t('dialog.drawingUnitsDlg.insUnits._15')
    case AcDbUnitsValue.Hectometers:
      return t('dialog.drawingUnitsDlg.insUnits._16')
    case AcDbUnitsValue.Gigameters:
      return t('dialog.drawingUnitsDlg.insUnits._17')
    case AcDbUnitsValue.Astronomical:
      return t('dialog.drawingUnitsDlg.insUnits._18')
    case AcDbUnitsValue.LightYears:
      return t('dialog.drawingUnitsDlg.insUnits._19')
    case AcDbUnitsValue.Parsecs:
      return t('dialog.drawingUnitsDlg.insUnits._20')
    case AcDbUnitsValue.USSurveyFeet:
      return t('dialog.drawingUnitsDlg.insUnits._21')
    case AcDbUnitsValue.USSurveyInch:
      return t('dialog.drawingUnitsDlg.insUnits._22')
    case AcDbUnitsValue.USSurveyYard:
      return t('dialog.drawingUnitsDlg.insUnits._23')
    case AcDbUnitsValue.USSurveyMile:
      return t('dialog.drawingUnitsDlg.insUnits._24')
    default:
      return t('dialog.drawingUnitsDlg.insUnits._0')
  }
}

const unitOptions = computed(() => {
  const values = Object.values(AcDbUnitsValue).filter(
    v => typeof v === 'number'
  ) as AcDbUnitsValue[]
  return values
    .filter(v => v <= AcDbUnitsValue.Max)
    .map(value => ({
      value,
      label: insertionUnitLabel(value)
    }))
})

const objectsStatus = computed(() => {
  const count = form.objectIds.length
  if (count === 0) return t('dialog.blockDlg.noObjectsSelected')
  return t('dialog.blockDlg.objectsSelected', { count })
})

function listUserBlockNames(): string[] {
  const db = AcApDocManager.instance?.curDocument?.database
  if (!db) return []
  const names: string[] = []
  for (const record of db.tables.blockTable.newIterator()) {
    const name = record.name
    if (AcDbBlockTableRecord.isModelSapceName(name)) continue
    if (AcDbBlockTableRecord.isPaperSapceName(name)) continue
    if (name.startsWith('*')) continue
    if (record.isXref) continue
    names.push(name)
  }
  return names.sort((a, b) => a.localeCompare(b))
}

function reportLockedExclusion(lockedCount: number) {
  if (lockedCount <= 0) return
  ElMessage.warning(
    `${lockedCount} ${AcApI18n.t('main.message.onLockedLayer')}`
  )
}

/** Drops locked-layer ids (same policy as `-BLOCK` / resolveSelectedEntities). */
function filterUnlockedObjectIds(ids: string[]): string[] {
  const db = AcApDocManager.instance?.curDocument?.database
  const filtered = excludeLockedLayerIds(db, ids)
  reportLockedExclusion(filtered.lockedCount)
  return filtered.ids
}

function resetForm() {
  Object.assign(form, createDefaultForm())
  existingNames.value = listUserBlockNames()
  const selection = AcApDocManager.instance?.curView?.selectionSet?.ids
  if (selection && selection.length > 0) {
    form.objectIds = filterUnlockedObjectIds([...selection])
  }
}

function handleOpen() {
  if (preserveFormOnOpen.value) {
    preserveFormOnOpen.value = false
    return
  }
  resetForm()
}

function handleCancel() {
  preserveFormOnOpen.value = false
  visible.value = false
}

async function withDialogHidden<T>(work: () => Promise<T>): Promise<T> {
  isPicking.value = true
  preserveFormOnOpen.value = true
  visible.value = false
  await nextTick()
  try {
    return await work()
  } finally {
    isPicking.value = false
    preserveFormOnOpen.value = true
    toggleDialog('BlockDefinitionDlg', true)
  }
}

async function pickBasePoint() {
  const editor = AcApDocManager.instance?.editor
  if (!editor || isPicking.value) return
  await withDialogHidden(async () => {
    const options = new AcEdPromptPointOptions(
      t('dialog.blockDlg.promptBasePoint')
    )
    const result = await editor.getPoint(options)
    if (result.status === AcEdPromptStatus.OK && result.value) {
      form.x = result.value.x
      form.y = result.value.y
      form.z = result.value.z
      form.baseOnScreen = false
    }
  })
}

async function selectObjects() {
  const editor = AcApDocManager.instance?.editor
  if (!editor || isPicking.value) return
  await withDialogHidden(async () => {
    const options = new AcEdPromptSelectionOptions(
      t('dialog.blockDlg.promptSelectObjects')
    )
    const result = await editor.getSelection(options)
    if (
      result.status === AcEdPromptStatus.OK &&
      result.value &&
      result.value.count > 0
    ) {
      form.objectIds = filterUnlockedObjectIds([...result.value.ids])
      form.objectsOnScreen = false
    }
  })
}

async function resolveBasePoint(): Promise<AcGePoint3d | undefined> {
  if (!form.baseOnScreen) {
    return new AcGePoint3d(form.x, form.y, form.z)
  }
  const editor = AcApDocManager.instance?.editor
  if (!editor) return undefined
  const options = new AcEdPromptPointOptions(
    t('dialog.blockDlg.promptBasePoint')
  )
  const result = await editor.getPoint(options)
  if (result.status !== AcEdPromptStatus.OK || !result.value) return undefined
  return new AcGePoint3d(result.value)
}

async function resolveObjectIds(): Promise<string[] | undefined> {
  if (!form.objectsOnScreen) {
    return form.objectIds.length > 0 ? [...form.objectIds] : undefined
  }
  const editor = AcApDocManager.instance?.editor
  if (!editor) return undefined
  const options = new AcEdPromptSelectionOptions(
    t('dialog.blockDlg.promptSelectObjects')
  )
  const result = await editor.getSelection(options)
  if (
    result.status !== AcEdPromptStatus.OK ||
    !result.value ||
    result.value.count === 0
  ) {
    return undefined
  }
  const ids = filterUnlockedObjectIds([...result.value.ids])
  return ids.length > 0 ? ids : undefined
}

function reopenPreservingForm() {
  preserveFormOnOpen.value = true
  toggleDialog('BlockDefinitionDlg', true)
}

async function handleOk() {
  const name = form.name.trim()
  const db = AcApDocManager.instance?.curDocument?.database
  if (!db) return

  const exists = db.tables.blockTable.has(name)
  const reason = acapValidateBlockName(db, name, { allowExisting: true })
  if (reason === 'empty') {
    ElMessage.warning(t('dialog.blockDlg.error.nameEmpty'))
    return
  }
  if (reason === 'invalid' || reason === 'reserved') {
    ElMessage.warning(t('dialog.blockDlg.error.nameInvalid', { name }))
    return
  }
  if (reason === 'xref') {
    ElMessage.warning(t('dialog.blockDlg.error.nameXref', { name }))
    return
  }

  if (exists) {
    try {
      await ElMessageBox.confirm(
        t('dialog.blockDlg.redefineConfirm', { name }),
        t('dialog.blockDlg.title'),
        {
          type: 'warning',
          confirmButtonText: t('dialog.blockDlg.yes'),
          cancelButtonText: t('dialog.blockDlg.no')
        }
      )
    } catch {
      return
    }
  }

  const needsScreen = form.baseOnScreen || form.objectsOnScreen
  if (needsScreen) {
    preserveFormOnOpen.value = true
    visible.value = false
    await nextTick()
  }

  try {
    const basePoint = await resolveBasePoint()
    if (!basePoint) {
      if (needsScreen) reopenPreservingForm()
      return
    }

    const objectIds = await resolveObjectIds()
    if (!objectIds || objectIds.length === 0) {
      ElMessage.warning(t('dialog.blockDlg.error.noObjects'))
      if (needsScreen) reopenPreservingForm()
      return
    }

    // Final pass: preselection / form state may predate a layer lock.
    const unlockedIds = filterUnlockedObjectIds(objectIds)
    if (unlockedIds.length === 0) {
      ElMessage.warning(t('dialog.blockDlg.error.noObjects'))
      if (needsScreen) reopenPreservingForm()
      return
    }

    const entities = unlockedIds
      .map(id => db.tables.blockTable.getEntityById(id))
      .filter((e): e is NonNullable<typeof e> => !!e)
    if (entities.length === 0) {
      ElMessage.warning(t('dialog.blockDlg.error.noObjects'))
      if (needsScreen) reopenPreservingForm()
      return
    }

    let redefined = false
    acapRunDatabaseEdit(db, 'BLOCK', () => {
      const result = acapDefineBlock(db, {
        name,
        entities,
        basePoint,
        retention: form.retention,
        redefine: exists,
        annotative: form.annotative,
        blockScaling: form.scaleUniformly
          ? AcDbBlockScaling.Uniform
          : AcDbBlockScaling.Any,
        explodability: form.allowExploding ? 1 : 0,
        blockInsertUnits: form.blockUnit,
        comments: form.description
      })
      redefined = result.redefined
    })

    if (redefined) {
      const inserts = acapFindLayoutInsertsDependingOnBlock(db, name)
      const view = AcApDocManager.instance?.curView
      if (view && inserts.length > 0) {
        view.updateEntity(inserts)
      }
    }

    preserveFormOnOpen.value = false
    visible.value = false
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('Circular')) {
      ElMessage.warning(t('dialog.blockDlg.error.circularRef', { name }))
    } else {
      ElMessage.error(message)
    }
    if (needsScreen) reopenPreservingForm()
  }
}
</script>

<style scoped>
.ml-block-dlg {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ml-block-dlg__name {
  width: 100%;
}

.ml-block-dlg__row {
  display: grid;
  grid-template-columns: 1fr 1.2fr 1fr;
  gap: 10px;
}

.ml-block-dlg__row--bottom {
  grid-template-columns: 1fr 1.6fr;
}

.ml-block-dlg__pane {
  min-width: 0;
}

.ml-block-dlg__pane--grow {
  flex: 1;
}

.ml-block-dlg__xyz {
  margin-top: 8px;
}

.ml-block-dlg__coord {
  width: 100%;
}

.ml-block-dlg__retention {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  margin-top: 8px;
  gap: 2px;
}

.ml-block-dlg__status {
  margin-top: 8px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.ml-block-dlg__units {
  width: 100%;
}
</style>
