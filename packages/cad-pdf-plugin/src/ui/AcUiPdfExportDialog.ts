import {
  AcApDocManager,
  AcApI18n,
  AcEdCommand,
  AcEdCommandStack,
  AcUiDialog,
  acuiFormButton,
  acuiFormRadios,
  acuiFormSection,
  acuiFormSelect,
  acuiFormSplit,
  acuiFormToggle
} from '@mlightcad/cad-simple-viewer'

import type {
  AcApPdfColorMode,
  AcApPdfExportOptions,
  AcApPdfModelSpaceFit,
  AcApPdfOrientation,
  AcApPdfPaperSpaceArea,
  AcApPdfTextMode
} from '../AcApPdfExportOptions.js'

function t(key: string): string {
  return AcApI18n.t(`dialog.exportPdfDlg.${key}`)
}

function buttonLabel(key: 'ok' | 'cancel' | 'close'): string {
  if (key === 'close') return AcApI18n.t('main.about.close')
  return AcApI18n.t(`main.textHeight.${key}`)
}

/**
 * Labelled dropdown whose tooltip explains the selected choice. Tooltips keep
 * the dialog as compact as a plot dialog.
 */
function selectWithTooltip<T extends string>(options: {
  label: string
  value: T
  choices: ReadonlyArray<{ value: T; label: string; hint: string }>
  onChange: (value: T) => void
}): HTMLElement {
  const updateTooltip = (value: T) => {
    field.root.title =
      options.choices.find(choice => choice.value === value)?.hint ?? ''
  }
  const field = acuiFormSelect<T>({
    label: options.label,
    value: options.value,
    options: options.choices,
    onChange: value => {
      updateTooltip(value)
      options.onChange(value)
    }
  })
  field.select.setAttribute('aria-label', options.label)
  updateTooltip(options.value)
  return field.root
}

/**
 * Export PDF dialog (`cpdf`).
 *
 * Collects {@link AcApPdfExportOptions} and, on OK, loads the PDF plugin via
 * `-cpdf` then runs {@link AcApPdfConvertor}. Command-line export without this
 * dialog is `-cpdf`.
 */
export class AcUiPdfExportDialog extends AcUiDialog {
  /** The dialog already on screen, so a second `cpdf` does not stack another. */
  private static current: AcUiPdfExportDialog | undefined

  /**
   * Opens the dialog and returns immediately.
   *
   * The command must not stay active while the dialog is open. A running
   * command makes the next command wait in `cancelActive` until this one
   * finishes, and this dialog does not end when that cancellation arrives.
   */
  static open(): void {
    if (this.current) return
    const dialog = new AcUiPdfExportDialog()
    this.current = dialog
    void dialog.show().finally(() => {
      if (this.current === dialog) this.current = undefined
    })
  }

  private modelSpaceFit: AcApPdfModelSpaceFit = 'smart'
  private paperSpaceArea: AcApPdfPaperSpaceArea = 'layout'
  private orientation: AcApPdfOrientation = 'default'
  private exportLayouts = true
  private exportEmptyLayouts = false
  private textMode: AcApPdfTextMode = 'text'
  private colorMode: AcApPdfColorMode = 'color'
  private busy = false

  constructor() {
    const view = AcApDocManager.instance.curView as
      | { container?: HTMLElement }
      | undefined
    super({
      host: view?.container,
      title: t('title'),
      closeLabel: buttonLabel('close'),
      dialogClassName: 'ml-ui-export-dialog ml-pdf-export-dialog',
      layoutWidth: false
    })
    this.build()
  }

  private build(): void {
    const area = acuiFormSection(t('plotAreaSection'))
    area.body.append(
      selectWithTooltip<AcApPdfModelSpaceFit>({
        label: t('modelSpace'),
        value: this.modelSpaceFit,
        choices: [
          {
            value: 'smart',
            label: t('modelSpaceSmart'),
            hint: t('modelSpaceSmartHint')
          },
          {
            value: 'extents',
            label: t('modelSpaceExtents'),
            hint: t('modelSpaceExtentsHint')
          },
          {
            value: 'display',
            label: t('modelSpaceDisplay'),
            hint: t('modelSpaceDisplayHint')
          }
        ],
        onChange: value => {
          this.modelSpaceFit = value
        }
      }),
      selectWithTooltip<AcApPdfPaperSpaceArea>({
        label: t('paperSpace'),
        value: this.paperSpaceArea,
        choices: [
          {
            value: 'layout',
            label: t('paperSpaceLayout'),
            hint: t('paperSpaceLayoutHint')
          },
          {
            value: 'extents',
            label: t('paperSpaceExtents'),
            hint: t('paperSpaceExtentsHint')
          }
        ],
        onChange: value => {
          this.paperSpaceArea = value
        }
      })
    )

    const orientation = acuiFormSection(t('orientationSection'))
    const orientationRadios = acuiFormRadios<AcApPdfOrientation>(
      [
        {
          value: 'default',
          label: t('orientationDefault'),
          title: t('orientationDefaultHint')
        },
        {
          value: 'landscape',
          label: t('orientationLandscape'),
          title: t('orientationTurnHint')
        },
        {
          value: 'portrait',
          label: t('orientationPortrait'),
          title: t('orientationTurnHint')
        }
      ],
      this.orientation,
      value => {
        this.orientation = value
      }
    )
    orientationRadios.root.style.flexDirection = 'column'
    orientation.body.append(orientationRadios.root)

    const layouts = acuiFormSection(t('layoutsSection'))
    const emptyToggle = acuiFormToggle({
      label: t('exportEmptyLayouts'),
      checked: this.exportEmptyLayouts,
      yes: t('yes'),
      no: t('no'),
      nested: true,
      onChange: checked => {
        this.exportEmptyLayouts = checked
      }
    })
    emptyToggle.root.title = t('exportEmptyLayoutsHint')
    emptyToggle.root.hidden = !this.exportLayouts
    const layoutsToggle = acuiFormToggle({
      label: t('exportLayouts'),
      checked: this.exportLayouts,
      yes: t('yes'),
      no: t('no'),
      onChange: checked => {
        this.exportLayouts = checked
        emptyToggle.root.hidden = !checked
      }
    })
    layoutsToggle.root.title = t('exportLayoutsHint')
    layouts.body.append(layoutsToggle.root, emptyToggle.root)

    const output = acuiFormSection(t('outputSection'))
    output.body.append(
      selectWithTooltip<AcApPdfTextMode>({
        label: t('text'),
        value: this.textMode,
        choices: [
          {
            value: 'text',
            label: t('textModeText'),
            hint: t('textModeTextHint')
          },
          {
            value: 'vector',
            label: t('textModeVector'),
            hint: t('textModeVectorHint')
          }
        ],
        onChange: value => {
          this.textMode = value
        }
      }),
      selectWithTooltip<AcApPdfColorMode>({
        label: t('color'),
        value: this.colorMode,
        choices: [
          {
            value: 'color',
            label: t('colorModeColor'),
            hint: t('colorModeColorHint')
          },
          {
            value: 'monochrome',
            label: t('colorModeMonochrome'),
            hint: t('colorModeMonochromeHint')
          }
        ],
        onChange: value => {
          this.colorMode = value
        }
      })
    )

    this.bodyEl.append(
      acuiFormSplit(area.root, orientation.root, layouts.root, output.root)
    )
    this.footerEl.append(
      acuiFormButton(buttonLabel('ok'), 'primary', () => {
        void this.confirm()
      }),
      acuiFormButton(buttonLabel('cancel'), 'secondary', () => this.close())
    )
  }

  private async confirm(): Promise<void> {
    if (this.busy) return
    this.busy = true
    const docManager = AcApDocManager.instance
    const options: AcApPdfExportOptions = {
      modelSpaceFit: this.modelSpaceFit,
      exportLayouts: this.exportLayouts,
      exportEmptyLayouts: this.exportLayouts ? this.exportEmptyLayouts : false,
      textMode: this.textMode,
      colorMode: this.colorMode,
      paperSpaceArea: this.paperSpaceArea,
      orientation: this.orientation
    }
    try {
      const loaded = await docManager.pluginManager.loadByTrigger('-cpdf')
      if (!loaded) {
        throw new Error(
          'PDF export plugin is not available. Install @mlightcad/cad-pdf-plugin.'
        )
      }
      const { AcApPdfConvertor, resolveAcApPdfExportOptions } =
        await import('@mlightcad/cad-pdf-plugin')
      const converter = new AcApPdfConvertor()
      await converter.convert(
        docManager.context,
        resolveAcApPdfExportOptions(options)
      )
      this.close()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      docManager.editor.showMessage(message, 'error')
      this.close()
    } finally {
      this.busy = false
    }
  }
}

/**
 * Opens {@link AcUiPdfExportDialog}.
 *
 * Registered as `cpdf` from the plugin `/register` module when a DOM exists,
 * so the plugin's command-line `cpdf` is left for Node hosts.
 */
export class AcApExportPdfDlgCmd extends AcEdCommand {
  /** Opening the dialog does not edit the database. */
  recordsUndoStack = false

  async execute(): Promise<void> {
    AcUiPdfExportDialog.open()
  }
}

/**
 * Claims `cpdf` for the dialog when this process has a DOM.
 *
 * A second call is a no-op. Node hosts skip this so `onLoad` can register
 * the prompt command.
 */
export function registerPdfExportDialogCommand(): void {
  if (typeof document === 'undefined') return
  const commandManager = AcApDocManager.instance.commandManager
  if (commandManager.lookupGlobalCmd('cpdf')) return
  commandManager.addCommand(
    AcEdCommandStack.SYSTEMT_COMMAND_GROUP_NAME,
    'cpdf',
    'cpdf',
    new AcApExportPdfDlgCmd()
  )
}
