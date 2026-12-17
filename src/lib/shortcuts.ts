export interface Combo {
  code: string
  meta: boolean
  ctrl: boolean
  alt: boolean
  shift: boolean
}

export interface KeyPress {
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

const combo = (code: string, mods: Partial<Omit<Combo, 'code'>> = {}): Combo => ({ code, meta: false, ctrl: false, alt: false, shift: false, ...mods })

export const SHORTCUT_GROUPS = ['Review steps', 'Lines and conversations', 'Plan review', 'Pages and drawer', 'Desk', 'Find', 'Writing'] as const
export type ShortcutGroup = (typeof SHORTCUT_GROUPS)[number]

interface ShortcutInfo {
  group: ShortcutGroup
  title: string
  text: string
  keys: Combo | null
}

const define = <Ids extends string>(shortcuts: Record<Ids, ShortcutInfo>) => shortcuts

export const SHORTCUTS = define({
  nextStep: { group: 'Review steps', title: 'Next step', text: 'Open the next step of the review order.', keys: combo('KeyJ') },
  prevStep: { group: 'Review steps', title: 'Previous step', text: 'Open the previous step of the review order.', keys: combo('KeyK') },
  fullScreen: { group: 'Review steps', title: 'Full screen', text: 'Hide everything above the review and keep the steps or files list with the current step or files, and leave again.', keys: combo('KeyF') },
  fullScreenAlt: {
    group: 'Review steps',
    title: 'Full screen, second shortcut',
    text: 'Same action. A shortcut with ⌘, ⌃ or ⌥ also works while you type in a comment.',
    keys: combo('KeyF', { alt: true }),
  },
  leaveFullScreen: { group: 'Review steps', title: 'Leave full screen', text: 'Only does something while in full screen.', keys: combo('Escape') },
  fullScreenNext: { group: 'Review steps', title: 'Next step in full screen', text: 'Only in full screen.', keys: combo('ArrowRight') },
  fullScreenPrev: { group: 'Review steps', title: 'Previous step in full screen', text: 'Only in full screen.', keys: combo('ArrowLeft') },
  reloadPr: { group: 'Review steps', title: 'Reload the PR', text: 'Reads the PR from GitHub again. Nothing you wrote is lost.', keys: combo('KeyR') },
  stepBack: { group: 'Review steps', title: 'Step history: back', text: 'Back to the step you were on before.', keys: combo('ArrowLeft', { alt: true, meta: true }) },
  stepForward: { group: 'Review steps', title: 'Step history: forward', text: 'Forward again after going back.', keys: combo('ArrowRight', { alt: true, meta: true }) },
  undoViewed: { group: 'Review steps', title: 'Undo viewed', text: 'Undo the last viewed mark.', keys: combo('KeyZ', { meta: true }) },
  commentLine: {
    group: 'Lines and conversations',
    title: 'Comment on the line under the mouse',
    text: 'Only while the mouse is over an added or removed line.',
    keys: combo('KeyC'),
  },
  askLine: {
    group: 'Lines and conversations',
    title: 'Ask Claude about the line under the mouse',
    text: 'Only while the mouse is over an added or removed line.',
    keys: combo('KeyQ'),
  },
  toggleConversations: {
    group: 'Lines and conversations',
    title: 'Collapse or show all conversations',
    text: 'May share its key with "Comment on the line": that one wins while the mouse is over a changed line.',
    keys: combo('KeyC'),
  },
  planNextPart: { group: 'Plan review', title: 'Next part of the plan', text: 'In the full-screen review of a plan.', keys: combo('BracketRight') },
  planPrevPart: { group: 'Plan review', title: 'Previous part of the plan', text: 'In the full-screen review of a plan.', keys: combo('BracketLeft') },
  planNextRow: { group: 'Plan review', title: 'Next row', text: 'Moves the focus down one row of the document.', keys: combo('KeyJ') },
  planPrevRow: { group: 'Plan review', title: 'Previous row', text: 'Moves the focus up one row of the document.', keys: combo('KeyK') },
  planNextThread: { group: 'Plan review', title: 'Next open thread', text: 'Goes to the next thread that is not resolved, in every part.', keys: combo('KeyN') },
  planComment: { group: 'Plan review', title: 'Write on the row', text: 'Opens the box on the focused row, to ask Claude or add a review comment.', keys: combo('KeyC') },
  drawer: { group: 'Pages and drawer', title: 'Sidebar', text: 'Show or hide the places and projects on the left. On a pull request it opens over the page.', keys: combo('KeyB', { meta: true }) },
  sidebar: {
    group: 'Pages and drawer',
    title: 'Files and steps side panel',
    text: 'Hide and show the panel with the file tree or the review steps, on the Changes tab.',
    keys: combo('KeyD', { meta: true }),
  },
  palette: { group: 'Pages and drawer', title: 'Open anything', text: 'Open any PR, ticket or item, paste a link, or run a command.', keys: combo('KeyK', { meta: true }) },
  newWork: { group: 'Pages and drawer', title: 'New…', text: 'Start a feature, bug, task or idea. In a browser ⌘N belongs to the browser: use ⌘K, then n.', keys: combo('KeyN', { meta: true }) },
  focusMode: { group: 'Pages and drawer', title: 'Focus mode', text: 'Only on the old pages (?old=1): dims everything that does not need you.', keys: combo('KeyF', { shift: true, meta: true }) },
  pageBack: { group: 'Pages and drawer', title: 'Page back', text: 'Back to the previous page: PR, project or hub.', keys: combo('BracketLeft', { meta: true }) },
  pageForward: { group: 'Pages and drawer', title: 'Page forward', text: 'Forward to the next page.', keys: combo('BracketRight', { meta: true }) },
  inboxDown: { group: 'Desk', title: 'Inbox: next row', text: 'Go down one row in the Inbox.', keys: combo('KeyJ') },
  inboxUp: { group: 'Desk', title: 'Inbox: previous row', text: 'Go up one row in the Inbox.', keys: combo('KeyK') },
  deskNext: { group: 'Desk', title: 'Next thing that needs you', text: 'Open the next thing blocked on you, from any screen. Wraps around.', keys: combo('KeyJ', { meta: true }) },
  deskDown: { group: 'Desk', title: 'Next Inbox item', text: 'Open what is below the current one in the Inbox, from its page.', keys: combo('ArrowDown', { alt: true }) },
  deskUp: { group: 'Desk', title: 'Previous Inbox item', text: 'Open what is above the current one in the Inbox, from its page.', keys: combo('ArrowUp', { alt: true }) },
  deskDone: { group: 'Desk', title: 'Done with this item', text: 'Clears the row or the page you are on from the Inbox until something about it changes.', keys: combo('KeyE') },
  deskSnooze: { group: 'Desk', title: 'Snooze this item for an hour', text: 'Parks the item you are on for an hour.', keys: combo('KeyS') },
  find: { group: 'Find', title: 'Find on the page', text: 'Open the find bar.', keys: combo('KeyF', { meta: true }) },
  findNext: { group: 'Find', title: 'Next match', text: 'While the find bar is open.', keys: combo('KeyG', { meta: true }) },
  findPrev: { group: 'Find', title: 'Previous match', text: 'While the find bar is open.', keys: combo('KeyG', { meta: true, shift: true }) },
  send: {
    group: 'Writing',
    title: 'Add to review, save or send',
    text: 'In a box with Ask and Add to review it adds to the review. In a box with Ask and Send it sends. In other boxes it saves or sends.',
    keys: combo('Enter', { meta: true }),
  },
  askNow: { group: 'Writing', title: 'Ask', text: 'In a box with Ask and Add to review, or Ask and Send: Claude answers now and changes nothing.', keys: combo('Enter', { alt: true }) },
})

export type ShortcutId = keyof typeof SHORTCUTS
export const SHORTCUT_IDS = Object.keys(SHORTCUTS) as ShortcutId[]
export type ShortcutChoices = Partial<Record<ShortcutId, Combo | null>>

export const comboOf = (choices: ShortcutChoices, id: ShortcutId): Combo | null => (id in choices ? (choices[id] ?? null) : SHORTCUTS[id].keys)

export const comboMatches = (wanted: Combo | null, event: KeyPress): boolean =>
  wanted !== null &&
  event.code === wanted.code &&
  event.metaKey === wanted.meta &&
  event.ctrlKey === wanted.ctrl &&
  event.altKey === wanted.alt &&
  event.shiftKey === wanted.shift

export const sameCombo = (one: Combo | null, other: Combo | null): boolean =>
  one !== null && other !== null && one.code === other.code && one.meta === other.meta && one.ctrl === other.ctrl && one.alt === other.alt && one.shift === other.shift

const MODIFIER_CODES = /^(Meta|Control|Alt|Shift)(Left|Right)$|^(CapsLock|Fn|OS)/

export const comboFromEvent = (event: KeyPress): Combo | null =>
  !event.code || MODIFIER_CODES.test(event.code)
    ? null
    : { code: event.code, meta: event.metaKey, ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey }

const CODE_LABELS: Record<string, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Enter: '↵',
  NumpadEnter: '↵',
  Escape: 'Esc',
  Space: 'Space',
  Tab: '⇥',
  Backspace: '⌫',
  Delete: '⌦',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
}

const codeLabel = (code: string): string => CODE_LABELS[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ')

export const comboLabel = (keys: Combo | null): string =>
  keys === null ? 'No shortcut' : `${keys.ctrl ? '⌃' : ''}${keys.alt ? '⌥' : ''}${keys.shift ? '⇧' : ''}${keys.meta ? '⌘' : ''}${codeLabel(keys.code)}`

export const worksWhileTyping = (keys: Combo | null): boolean => keys !== null && (keys.meta || keys.ctrl || keys.alt)

const SHARED_ON_PURPOSE: [ShortcutId, ShortcutId][] = [
  ['commentLine', 'toggleConversations'],
  ['fullScreen', 'fullScreenAlt'],
  ['fullScreen', 'leaveFullScreen'],
  ['fullScreenAlt', 'leaveFullScreen'],
]

// The Inbox and a pull request are never on screen together, so their keys cannot get in each other's way.
const PR_GROUPS: ReadonlySet<ShortcutGroup> = new Set(['Review steps', 'Lines and conversations'])
const onInboxOnly = (id: ShortcutId) => id === 'inboxDown' || id === 'inboxUp'
// The full-screen plan review covers the page it opens on, so it may reuse the keys of a pull request and the Inbox.
const onPlanReview = (id: ShortcutId) => SHORTCUTS[id].group === 'Plan review'
const onOtherPages = (one: ShortcutId, other: ShortcutId) => (onInboxOnly(one) && PR_GROUPS.has(SHORTCUTS[other].group)) || (onPlanReview(one) && (PR_GROUPS.has(SHORTCUTS[other].group) || onInboxOnly(other)))

const sharedOnPurpose = (one: ShortcutId, other: ShortcutId) =>
  onOtherPages(one, other) ||
  onOtherPages(other, one) ||
  SHARED_ON_PURPOSE.some(([first, second]) => (first === one && second === other) || (first === other && second === one))

export const clashesOf = (choices: ShortcutChoices, id: ShortcutId): ShortcutId[] =>
  SHORTCUT_IDS.filter((other) => other !== id && !sharedOnPurpose(id, other) && sameCombo(comboOf(choices, id), comboOf(choices, other)))

const isCombo = (value: unknown): value is Combo => {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.code === 'string' &&
    typeof candidate.meta === 'boolean' &&
    typeof candidate.ctrl === 'boolean' &&
    typeof candidate.alt === 'boolean' &&
    typeof candidate.shift === 'boolean'
  )
}

const LEGACY_HISTORY: Record<string, [Combo, Combo]> = {
  ctrlMinus: [combo('Minus', { ctrl: true }), combo('Minus', { ctrl: true, shift: true })],
  altArrows: [combo('ArrowLeft', { alt: true }), combo('ArrowRight', { alt: true })],
}

const LEGACY_DRAWER: Record<string, Combo | null> = {
  metaBackslash: combo('Backslash', { meta: true }),
  metaShiftE: combo('KeyE', { meta: true, shift: true }),
  ctrlB: combo('KeyB', { ctrl: true }),
  off: null,
}

export const readChoices = (stored: { shortcuts?: unknown; historyKeys?: unknown; drawerKey?: unknown }): ShortcutChoices => {
  const choices: ShortcutChoices = {}
  const history = typeof stored.historyKeys === 'string' ? LEGACY_HISTORY[stored.historyKeys] : undefined
  if (history) [choices.stepBack, choices.stepForward] = history
  if (typeof stored.drawerKey === 'string' && stored.drawerKey in LEGACY_DRAWER) choices.drawer = LEGACY_DRAWER[stored.drawerKey]
  const saved = typeof stored.shortcuts === 'object' && stored.shortcuts !== null ? (stored.shortcuts as Record<string, unknown>) : {}
  for (const id of SHORTCUT_IDS) {
    if (!(id in saved)) continue
    const value = saved[id]
    if (value === null || isCombo(value)) choices[id] = value
  }
  return choices
}
