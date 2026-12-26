import { refreshHub } from '../../hub/useHub'
import { call } from '../shell/api'
import { showToast } from '../ui/kit'
import type { PaletteEntry } from './palette'
import { placeLink } from './routes'

const tell = (said: string, work: () => Promise<unknown>) => async () => {
  try {
    await work()
    showToast(said)
  } catch (failure) {
    showToast(failure instanceof Error ? failure.message : String(failure))
  }
}

const SECTIONS: [string, string, string][] = [
  ['general', 'Autopilot', 'level off ask me first recommended custom work hours messages qa bugs without a project'],
  ['integrations', 'Connections', 'linear key integrations'],
  ['slack', 'Connections › Slack', 'alerts escalations channels'],
  ['machines', 'Connections › Machines', 'ssh investigations load'],
  ['review', 'Review', 'fold never skip rules imports builders types'],
  ['device', 'Display', 'text size comment width this device'],
  ['menu-bar', 'Mac menu bar', 'notifications'],
  ['how-to-use', 'How to use', 'help guide video start'],
  ['keyboard', 'Keys', 'keyboard shortcuts'],
]

// What you could start by hand, without looking for the page it lives on.
export const commandsOf = (projects: readonly { ticket: string; title: string }[]): PaletteEntry[] => [
  { id: 'do-sync', title: 'Read GitHub and Linear again now', words: 'sync refresh reload', rank: 4, run: tell('The list is up to date.', () => refreshHub(true)) },
  { id: 'do-alerts', title: 'Read the alert channels now', words: 'slack production escalations', rank: 4, run: tell('Claude reads the alert channels. New ones show in the Inbox.', () => call('/work/alerts', {})) },
  { id: 'do-waits', title: 'Check the wait threads now', words: 'waiting answer slack', rank: 4, run: tell('Claude reads the threads you wait on.', () => call('/waits/check', {})) },
  { id: 'do-pause', title: 'Pause Autopilot in all projects', words: 'pause all stop', rank: 4, run: tell('Autopilot is paused. What already runs finishes.', () => call('/autopilot/pause', { paused: true })) },
  ...projects.map(({ ticket, title }) => ({ id: `do-requests-${ticket}`, title: `Look for requests in Slack · ${title}`, detail: ticket, words: `${ticket} improvement scan check channel`, rank: 5, run: tell('Claude reads the channel. New requests show in the Inbox.', () => call(`/jobs?ticket=${encodeURIComponent(ticket)}`, { kind: 'improvements', subject: ticket, input: {} })) })),
  { id: 'go-tickets', title: 'Tickets for you', words: 'linear assigned start work', href: placeLink('work', { view: 'tickets' }), rank: 4 },
  { id: 'go-this-app', title: 'This app: notes, feedback review, future ideas', words: 'improve the tool', href: placeLink('work', { filter: 'this-app' }), rank: 4 },
  { id: 'go-watching', title: 'Watching: timers, rollouts, waits', words: 'activity demo', href: placeLink('activity', { view: 'watching' }), rank: 4 },
  ...SECTIONS.map(([section, name, words]) => ({ id: `go-settings-${section}`, title: `Settings › ${name}`, words, href: placeLink('settings', { section }), rank: 5 })),
]
