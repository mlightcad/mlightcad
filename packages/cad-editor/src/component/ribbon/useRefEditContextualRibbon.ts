import type { AcEdCommandEventArgs } from '@mlightcad/cad-simple-viewer'
import { acapRefEditSession } from '@mlightcad/cad-simple-viewer'
import type { RibbonTabModel } from '@mlightcad/ribbon'
import { onMounted, onUnmounted, type Ref, ref } from 'vue'

import { useRibbonContextualTab } from '../../composable'
import {
  refCloseDiscard,
  refCloseSave,
  refSetAdd,
  refSetRemove
} from '../../svg'

const REFEDIT_CONTEXTUAL_TAB_ID = 'refedit-context'
const REFEDIT_COMMAND_GLOBAL_NAMES = [
  'REFEDIT',
  '-REFEDIT',
  'REFSET',
  'REFSETADD',
  'REFSETREMOVE',
  'REFCLOSE',
  'REFCLOSESAVE',
  'REFCLOSEDISCARD'
] as const

type Translate = (key: string) => string

interface UseRefEditContextualRibbonOptions {
  activeTabId: Ref<string>
}

/**
 * Builds the AutoCAD-style Edit Reference contextual ribbon tab and keeps it
 * visible for the life of an in-place REFEDIT session.
 */
export function useRefEditContextualRibbon({
  activeTabId
}: UseRefEditContextualRibbonOptions) {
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
    tabId: REFEDIT_CONTEXTUAL_TAB_ID,
    commandGlobalNames: REFEDIT_COMMAND_GLOBAL_NAMES
  })

  const isSessionActive = ref(acapRefEditSession.isActive)

  const syncFromSession = () => {
    const active = acapRefEditSession.isActive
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
    acapRefEditSession.events.sessionChanged.addEventListener(onSessionChanged)
    syncFromSession()
  })

  onUnmounted(() => {
    acapRefEditSession.events.sessionChanged.removeEventListener(
      onSessionChanged
    )
  })

  const handleCommandWillStart = (args: AcEdCommandEventArgs) => {
    baseHandleCommandWillStart(args)
    if (isContextCommand(args) || acapRefEditSession.isActive) {
      showContextTab()
    }
  }

  const handleCommandEnded = (args: AcEdCommandEventArgs) => {
    // Keep the Edit Reference tab for the life of the session; only the
    // shared helper's command-active flag needs clearing here.
    if (isContextCommand(args)) {
      // Mirror useRibbonContextualTab.handleCommandEnded without hiding when
      // REFEDIT/REFSET leave an open working set.
      if (acapRefEditSession.isActive) {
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
      id: REFEDIT_CONTEXTUAL_TAB_ID,
      title: t('main.ribbon.tab.refeditContext'),
      contextual: true,
      contextualMode: 'exclusive',
      contextualColor: '#2a6ebf',
      visible: isVisible.value || isSessionActive.value,
      groups: [
        {
          id: 'refedit-edit-group',
          title: t('main.ribbon.refedit.group.editReference'),
          orientation: 'row',
          collections: [
            {
              id: 'refedit-edit-main',
              layout: 'row',
              items: [
                {
                  id: 'cmd-refclosesave',
                  type: 'button',
                  label: t('main.ribbon.refedit.command.save'),
                  tooltip: t('main.ribbon.refedit.tooltip.save'),
                  size: 'large',
                  props: {
                    icon: refCloseSave,
                    labelWrapLines: 2,
                    labelWrapWidth: 'max-content'
                  }
                },
                {
                  id: 'cmd-refclosediscard',
                  type: 'button',
                  label: t('main.ribbon.refedit.command.discard'),
                  tooltip: t('main.ribbon.refedit.tooltip.discard'),
                  size: 'large',
                  props: {
                    icon: refCloseDiscard,
                    labelWrapLines: 2,
                    labelWrapWidth: 'max-content'
                  }
                },
                {
                  id: 'cmd-refsetadd',
                  type: 'button',
                  label: t('main.ribbon.refedit.command.addToWorkingSet'),
                  tooltip: t('main.ribbon.refedit.tooltip.addToWorkingSet'),
                  size: 'large',
                  props: {
                    icon: refSetAdd,
                    labelWrapLines: 2,
                    labelWrapWidth: 'max-content'
                  }
                },
                {
                  id: 'cmd-refsetremove',
                  type: 'button',
                  label: t('main.ribbon.refedit.command.removeFromWorkingSet'),
                  tooltip: t('main.ribbon.refedit.tooltip.removeFromWorkingSet'),
                  size: 'large',
                  props: {
                    icon: refSetRemove,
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
