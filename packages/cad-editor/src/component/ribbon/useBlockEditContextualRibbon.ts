import type { AcEdCommandEventArgs } from '@mlightcad/cad-simple-viewer'
import { acapBlockEditSession } from '@mlightcad/cad-simple-viewer'
import type { RibbonTabModel } from '@mlightcad/ribbon'
import { onMounted, onUnmounted, type Ref, ref } from 'vue'

import { useRibbonContextualTab } from '../../composable'
import {
  closeBlockEditor,
  editBlock,
  saveBlock,
  saveBlockAs
} from '../../svg'

const BEDIT_CONTEXTUAL_TAB_ID = 'bedit-context'
const BEDIT_COMMAND_GLOBAL_NAMES = [
  'BEDIT',
  '-BEDIT',
  'BSAVE',
  'BSAVEAS',
  'BCLOSE',
  'BCLOSESAVE',
  'BCLOSEDISCARD'
] as const

type Translate = (key: string) => string

interface UseBlockEditContextualRibbonOptions {
  activeTabId: Ref<string>
}

/**
 * Builds the AutoCAD-style Block Editor contextual ribbon tab and keeps it
 * visible for the life of a BEDIT session.
 */
export function useBlockEditContextualRibbon({
  activeTabId
}: UseBlockEditContextualRibbonOptions) {
  const {
    isVisible,
    isCommandActive,
    showContextTab,
    hideContextTab,
    handleCommandWillStart: baseHandleCommandWillStart,
    handleCommandEnded: baseHandleCommandEnded,
    isContextCommand
  } = useRibbonContextualTab({
    activeTabId,
    tabId: BEDIT_CONTEXTUAL_TAB_ID,
    commandGlobalNames: BEDIT_COMMAND_GLOBAL_NAMES
  })

  const isSessionActive = ref(acapBlockEditSession.isActive)

  const syncFromSession = () => {
    const active = acapBlockEditSession.isActive
    isSessionActive.value = active
    if (active) {
      showContextTab()
    } else if (!isCommandActive.value) {
      hideContextTab()
    }
  }

  const onSessionChanged = () => {
    syncFromSession()
  }

  onMounted(() => {
    acapBlockEditSession.events.sessionChanged.addEventListener(
      onSessionChanged
    )
    syncFromSession()
  })

  onUnmounted(() => {
    acapBlockEditSession.events.sessionChanged.removeEventListener(
      onSessionChanged
    )
  })

  const handleCommandWillStart = (args: AcEdCommandEventArgs) => {
    baseHandleCommandWillStart(args)
    if (isContextCommand(args) || acapBlockEditSession.isActive) {
      showContextTab()
    }
  }

  const handleCommandEnded = (args: AcEdCommandEventArgs) => {
    if (isContextCommand(args)) {
      if (acapBlockEditSession.isActive) {
        showContextTab()
        return
      }
      baseHandleCommandEnded(args)
      return
    }
    baseHandleCommandEnded(args)
  }

  const buildContextualTab = (t: Translate): RibbonTabModel => {
    return {
      id: BEDIT_CONTEXTUAL_TAB_ID,
      title: t('main.ribbon.tab.beditContext'),
      contextual: true,
      contextualMode: 'exclusive',
      contextualColor: '#c4a35a',
      visible: isVisible.value || isSessionActive.value,
      groups: [
        {
          id: 'bedit-open-save-group',
          title: t('main.ribbon.bedit.group.openSave'),
          orientation: 'row',
          collections: [
            {
              id: 'bedit-open-save-main',
              layout: 'row',
              items: [
                {
                  id: 'cmd-bedit',
                  type: 'button',
                  label: t('main.ribbon.bedit.command.editBlock'),
                  tooltip: t('main.ribbon.bedit.tooltip.editBlock'),
                  size: 'large',
                  props: {
                    icon: editBlock,
                    labelWrapLines: 2,
                    labelWrapWidth: 'max-content'
                  }
                },
                {
                  id: 'cmd-bsave',
                  type: 'button',
                  label: t('main.ribbon.bedit.command.saveBlock'),
                  tooltip: t('main.ribbon.bedit.tooltip.saveBlock'),
                  size: 'large',
                  props: {
                    icon: saveBlock,
                    labelWrapLines: 2,
                    labelWrapWidth: 'max-content'
                  }
                },
                {
                  id: 'cmd-bsaveas',
                  type: 'button',
                  label: t('main.ribbon.bedit.command.saveBlockAs'),
                  tooltip: t('main.ribbon.bedit.tooltip.saveBlockAs'),
                  size: 'large',
                  props: {
                    icon: saveBlockAs,
                    labelWrapLines: 2,
                    labelWrapWidth: 'max-content'
                  }
                }
              ]
            }
          ]
        },
        {
          id: 'bedit-close-group',
          title: t('main.ribbon.bedit.group.close'),
          orientation: 'row',
          collections: [
            {
              id: 'bedit-close-main',
              layout: 'row',
              items: [
                {
                  id: 'cmd-bclose',
                  type: 'button',
                  label: t('main.ribbon.bedit.command.closeBlockEditor'),
                  tooltip: t('main.ribbon.bedit.tooltip.closeBlockEditor'),
                  size: 'large',
                  props: {
                    icon: closeBlockEditor,
                    labelWrapLines: 2,
                    labelWrapWidth: 'max-content'
                  }
                }
              ]
            }
          ]
        }
      ]
    }
  }

  return {
    isVisible,
    isSessionActive,
    handleCommandWillStart,
    handleCommandEnded,
    buildContextualTab
  }
}
