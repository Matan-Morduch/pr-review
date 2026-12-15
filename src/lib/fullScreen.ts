import type { PrTab } from '../factory/prPlace'

type FullScreenInput = {
  wanted: boolean
  tab: PrTab
  onStep: boolean
  showsFiles: boolean
  explainPage: boolean
  claudeChat: boolean
  sidebarCollapsed: boolean
}

export const fullScreenParts = ({ wanted, tab, onStep, showsFiles, explainPage, claudeChat, sidebarCollapsed }: FullScreenInput) => {
  const changesFocus = wanted && tab === 'changes' && (onStep || showsFiles)
  const explainFocus = wanted && tab === 'walkthrough' && explainPage
  const consoleFocus = wanted && tab === 'claude' && claudeChat
  return { changesFocus, explainFocus, consoleFocus, focus: changesFocus || explainFocus || consoleFocus, sideHidden: sidebarCollapsed }
}
