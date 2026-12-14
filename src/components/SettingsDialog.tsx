import { BeakerIcon, KeyIcon, PlugIcon, ServerIcon, SkipIcon, TypographyIcon, XIcon } from '@primer/octicons-react'
import { useEffect, useState } from 'react'
import { fetchConfig, fetchDevtestMailbox, fetchQaCreators, saveDevtestMailbox, fetchSkipReview, type QaSettings, saveLinearKey, saveQaCreators, saveSkipReview, type SkipReviewSettings } from '../api'
import {
  type ClickAction,
  type ClickKey,
  CLICK_KEYS,
  type FlagKey,
  resetShortcut,
  resetShortcuts,
  resetTextSizes,
  setShortcut,
  setTextSize,
  type Settings,
  SETTINGS,
  TEXT_SIZE_MAX,
  TEXT_SIZE_MIN,
  TEXT_SIZE_STEP,
  TEXT_SIZES,
} from '../lib/settings'
import { isReady, loadSummary, recommendMachine } from '../hub/machinePick'
import { checkMachineLoads, useMachines } from '../lib/machines'
import { ActionButton } from './ActionButton'
import { clashesOf, comboFromEvent, comboLabel, comboOf, SHORTCUT_GROUPS, SHORTCUT_IDS, type ShortcutId, SHORTCUTS } from '../lib/shortcuts'

interface Props {
  settings: Settings
  onToggle: (key: FlagKey) => void
  onClickKey: (action: ClickAction, key: ClickKey) => void
  onClose: () => void
  onSkipChanged?: () => void
}

const SKIP_RULES: { key: keyof SkipReviewSettings; title: string; text: string; note: string }[] = [
  {
    key: 'imports',
    title: 'Import lines',
    text: 'Changed import lines of Go, TypeScript/JavaScript and Python files are marked viewed when a PR loads, so they fold away and get no step.',
    note: 'On by default. Turning it off stops new marks; lines already saved as viewed stay viewed.',
  },
  {
    key: 'builders',
    title: 'Builder files',
    text: 'Every changed line of a builder file is marked viewed: a code file named builder, *-builder, *_builder or *-builders, or any code file in a folder named like that.',
    note: 'Off by default. A PR with no review order yet gets it at once. A PR that already has an order is not changed: it shows what would be marked and an Apply button.',
  },
]

const SkipReview = ({ onChanged }: { onChanged?: () => void }) => {
  const [rules, setRules] = useState<SkipReviewSettings | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => {
    fetchSkipReview()
      .then(setRules)
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error)))
  }, [])
  const toggle = (key: keyof SkipReviewSettings) => {
    if (!rules) return
    const next = { ...rules, [key]: !rules[key] }
    setRules(next)
    saveSkipReview(next)
      .then((saved) => {
        setRules(saved)
        setMessage(null)
        onChanged?.()
      })
      .catch((error: unknown) => {
        setRules(rules)
        setMessage(`Not saved: ${error instanceof Error ? error.message : String(error)}`)
      })
  }
  return (
    <>
      {SKIP_RULES.map((rule) => (
        <label className="settings-card settings-flag" key={rule.key}>
          <span>
            <span className="setting-title">{rule.title}</span>
            <span className="setting-text">{rule.text}</span>
            <span className="setting-text muted">{rule.note}</span>
          </span>
          <input className="switch" type="checkbox" role="switch" checked={rules?.[rule.key] ?? false} disabled={!rules} onChange={() => toggle(rule.key)} />
        </label>
      ))}
      {message && <div className="setting-text">{message}</div>}
    </>
  )
}

const Machines = () => {
  const machines = useMachines()
  const [name, setName] = useState('')
  const [host, setHost] = useState('')
  const [team, setTeam] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => checkMachineLoads(false), [])
  const recommended = machines.loads ? recommendMachine(machines.loads) : null
  const failed = (failure: unknown) => setMessage(failure instanceof Error ? failure.message : String(failure))
  const add = () => {
    setMessage(null)
    return machines
      .add(name.trim(), host.trim(), team)
      .then(() => {
        setName('')
        setHost('')
        setTeam(false)
        checkMachineLoads(true)
      })
      .catch(failed)
  }
  return (
    <>
      <div className="settings-card">
        <div className="text-size-row">
          <span className="setting-text muted">
            A project, or a PR outside a project, works on one machine: its Claude sessions and its checkout live there. The app reaches a machine with ssh and needs a clone of the repo, Claude Code and a logged-in gh on it.
          </span>
          <button className="btn" onClick={() => checkMachineLoads(true)} disabled={machines.loadsLoading}>
            {machines.loadsLoading ? 'Checking…' : 'Check now'}
          </button>
        </div>
        {machines.machines.map((machine) => {
          const load = machines.loads?.find((candidate) => candidate.id === machine.id) ?? null
          const state = !load ? 'checking' : !load.reachable ? 'no answer' : isReady(load) ? 'ready' : 'not ready'
          return (
            <div className="machine-row" key={machine.id}>
              <span>
                <span className="setting-title">
                  {machine.name} <span className={state === 'ready' ? 'hub-text-approved' : state === 'checking' ? 'muted' : 'hub-text-changed'}>{state}</span>
                  {machine.id === recommended && <span className="muted"> · least busy</span>}
                </span>
                <span className="setting-text muted">
                  ssh {machine.host}
                  {machine.builtIn ? ' · default' : ''}
                  {machine.account === 'team' ? ` · team account: reads team designs${machines.investigations ? '' : ', investigates alerts'}` : ''}
                  {machines.investigations === machine.id ? ' · investigates alerts and escalations' : ''}
                </span>
                {load && <span className="setting-text muted">{loadSummary(load)}</span>}
                {load?.reachable &&
                  load.problems.map((problem) => (
                    <span className="setting-text hub-text-changed" key={problem}>
                      {problem}
                    </span>
                  ))}
              </span>
              {!machine.builtIn && (
                <ActionButton className="btn-link" onClick={() => machines.remove(machine.id).catch(failed)} title="Only possible while no project or PR uses it">
                  Remove
                </ActionButton>
              )}
            </div>
          )
        })}
        <label className="setting-text">
          Alerts and escalations are investigated on{' '}
          <select value={machines.investigations ?? ''} onChange={(event) => void machines.chooseInvestigations(event.target.value || null).catch(failed)} aria-label="Machine for investigations">
            <option value="">the team-account machine</option>
            {machines.machines.map((machine) => (
              <option key={machine.id} value={machine.id}>
                {machine.name}
              </option>
            ))}
          </select>
          . Investigations already started stay on their machine.
        </label>
      </div>
      <div className="settings-card">
        <span className="setting-title">Add a machine</span>
        <span className="setting-text muted">The ssh host is what you type after "ssh": a host from your ssh config, or user@host.</span>
        <div className="machine-add">
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Name, for example homebox" spellCheck={false} aria-label="Machine name" />
          <input value={host} onChange={(event) => setHost(event.target.value)} placeholder="user@host" spellCheck={false} aria-label="ssh host" />
          <ActionButton className="btn btn-primary" onClick={add} disabled={!name.trim() || !host.trim()}>
            Add
          </ActionButton>
        </div>
        <label className="setting-text">
          <input type="checkbox" checked={team} onChange={(event) => setTeam(event.target.checked)} /> Logged in to the team Claude account: it reads team design canvases and investigates alerts
        </label>
        {message && <div className="setting-text hub-text-changed">{message}</div>}
      </div>
    </>
  )
}

const LinearAccess = () => {
  const [connected, setConnected] = useState<boolean | null>(null)
  const [key, setKey] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    fetchConfig()
      .then((config) => setConnected(config.linear))
      .catch(() => setConnected(null))
  }, [])
  const save = (value: string) => {
    setSaving(true)
    return saveLinearKey(value)
      .then((saved) => {
        setConnected(saved.linear)
        setKey('')
        setMessage(saved.linear ? `Connected as ${saved.name}.` : 'Key removed.')
      })
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error)))
      .finally(() => setSaving(false))
  }
  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <span className="setting-title">Linear</span>
        <span className={`pill ${connected ? 'pill-done' : ''}`}>{connected === null ? 'checking…' : connected ? 'connected' : 'not connected'}</span>
      </div>
      <div className="setting-text">
        Lets the hub read a project's parent ticket, its sub-tickets and the PRs linked to them. Read-only use. Create a personal API key in Linear
        → Settings → Security &amp; access → Personal API keys.
      </div>
      <div className="setting-text muted">
        {connected ? 'A key is saved. It is stored only on the server, in data/config.json, and is never shown again.' : 'The key is stored only on the server, in data/config.json.'}
      </div>
      <div className="linear-row">
        <input
          type="password"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          placeholder={connected ? 'Paste a new key to replace it' : 'Paste your Linear API key'}
          autoComplete="off"
          spellCheck={false}
          aria-label="Linear API key"
        />
        <ActionButton className="btn btn-primary" onClick={() => save(key)} disabled={saving || !key.trim()}>
          {saving ? 'Checking…' : 'Save key'}
        </ActionButton>
        {connected && (
          <ActionButton className="btn" onClick={() => save('')} disabled={saving}>
            Remove
          </ActionButton>
        )}
      </div>
      {message && <div className="setting-text">{message}</div>}
    </div>
  )
}

const DevtestMailbox = () => {
  const [saved, setSaved] = useState<{ user: string; saved: boolean } | null>(null)
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    fetchDevtestMailbox()
      .then((view) => {
        setSaved(view)
        setUser(view.user)
      })
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error)))
  }, [])
  const save = (change: { user?: string; appPassword?: string; clear?: boolean }) => {
    setSaving(true)
    setMessage(null)
    return saveDevtestMailbox(change)
      .then((view) => {
        setSaved(view)
        setUser(view.user)
        setPassword('')
        setMessage(view.saved ? 'Saved. Dev tests get it on their machine when they start.' : 'Removed.')
      })
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error)))
      .finally(() => setSaving(false))
  }
  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <span className="setting-title">Dev test mailbox</span>
        <span className={`pill ${saved?.saved ? 'pill-done' : ''}`}>{saved === null ? 'checking…' : saved.saved ? 'saved' : 'not set'}</span>
      </div>
      <div className="setting-text">
        The mailbox the Playwright specs read emailed sign-in codes from (GMAIL_USER and GMAIL_APP_PASSWORD, the same as the CI secrets). With it, Claude runs a dev test on its machine in seconds before pushing to CI once.
      </div>
      <div className="setting-text muted">Stored only in data/config.json on the app machine. When a dev test starts, the app writes it to ~/.pr-review/devtest.env on that test machine (only you can read it). The password is never shown again.</div>
      <div className="linear-row">
        <input value={user} onChange={(event) => setUser(event.target.value)} placeholder="Mailbox address" autoComplete="off" spellCheck={false} aria-label="Mailbox address" />
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={saved?.saved ? 'New app password, or leave empty to keep it' : 'App password'} autoComplete="off" spellCheck={false} aria-label="Mailbox app password" />
        <ActionButton className="btn btn-primary" disabled={saving || !user.trim() || (!saved?.saved && !password.trim())} onClick={() => save({ user, appPassword: password })}>
          {saving ? 'Saving…' : 'Save'}
        </ActionButton>
        {saved?.saved && (
          <ActionButton className="btn" disabled={saving} onClick={() => save({ clear: true })}>
            Remove
          </ActionButton>
        )}
      </div>
      {message && <div className="setting-text">{message}</div>}
    </div>
  )
}

const AutomaticToQa = () => {
  const [qa, setQa] = useState<QaSettings | null>(null)
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    fetchQaCreators()
      .then(setQa)
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error)))
  }, [])
  const save = (ids: string[]) => {
    setSaving(true)
    setMessage(null)
    return saveQaCreators(ids)
      .then((saved) => {
        setQa(saved)
        setSearch('')
      })
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error)))
      .finally(() => setSaving(false))
  }
  const chosenIds = (qa?.chosen ?? []).map((user) => user.id)
  const term = search.trim().toLowerCase()
  const matches = term ? (qa?.users ?? []).filter((user) => !chosenIds.includes(user.id) && user.name.toLowerCase().includes(term)).slice(0, 8) : []
  return (
    <div className="settings-card">
      <div className="settings-card-head">
        <span className="setting-title">Automatic to QA</span>
        <span className="pill">{chosenIds.length} {chosenIds.length === 1 ? 'person' : 'people'}</span>
      </div>
      <div className="setting-text">
        When a dev test on demo passes, the app moves a bug to Ready for QA only when one of these people opened the ticket. Every other bug moves to Done. CS escalations and tickets with a pull request still open never move by themselves.
      </div>
      <div className="qa-chips">
        {(qa?.chosen ?? []).map((user) => (
          <span key={user.id} className="qa-chip">
            {user.name}
            <ActionButton className="btn-link" disabled={saving} onClick={() => save(chosenIds.filter((id) => id !== user.id))} aria-label={`Remove ${user.name}`} title="Remove">
              ×
            </ActionButton>
          </span>
        ))}
        {qa && chosenIds.length === 0 && <span className="muted">Nobody yet: every dev-tested bug moves to Done.</span>}
      </div>
      <div className="qa-add">
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={qa?.users.length ? 'Add a Linear user: type a name' : 'Connect Linear above to pick people'} disabled={!qa?.users.length || saving} aria-label="Find a Linear user" spellCheck={false} />
        {matches.length > 0 && (
          <ul className="qa-matches" role="listbox">
            {matches.map((user) => (
              <li key={user.id}>
                <ActionButton className="btn-link" onClick={() => save([...chosenIds, user.id])}>
                  {user.name}
                </ActionButton>
              </li>
            ))}
          </ul>
        )}
      </div>
      {message && <div className="setting-text hub-text-changed">{message}</div>}
    </div>
  )
}

const FIXED_KEYS: [string, string][] = [
  ['Esc', 'Close a dialog, a menu, the find bar or a comment box'],
  ['↵ / ⇧↵', 'Next / previous match, inside the find box'],
  ['⌘Z / ⇧⌘Z', 'Undo / redo your typing, while the cursor is in a text box'],
]

const ShortcutRow = ({ id, settings }: { id: ShortcutId; settings: Settings }) => {
  const [recording, setRecording] = useState(false)
  const info = SHORTCUTS[id]
  const keys = comboOf(settings.shortcuts, id)
  const changed = id in settings.shortcuts
  const clashes = clashesOf(settings.shortcuts, id)
  useEffect(() => {
    if (!recording) return
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopImmediatePropagation()
      const pressed = comboFromEvent(event)
      if (!pressed) return
      const plainEscape = pressed.code === 'Escape' && !pressed.meta && !pressed.ctrl && !pressed.alt && !pressed.shift
      if (!plainEscape || id === 'leaveFullScreen') setShortcut(id, pressed)
      setRecording(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording, id])
  return (
    <div className="keymap-row">
      <span>
        <span className="setting-title">{info.title}</span>
        <span className="setting-text muted">{info.text}</span>
        {clashes.length > 0 && (
          <span className="setting-text hub-text-changed">Same keys as: {clashes.map((other) => SHORTCUTS[other].title).join(', ')}. Both will fire.</span>
        )}
      </span>
      <span className="shortcut-controls">
        <button
          className={`btn shortcut-keys${recording ? ' shortcut-recording' : ''}`}
          onClick={() => setRecording(!recording)}
          onBlur={() => setRecording(false)}
          title={recording ? (id === 'leaveFullScreen' ? 'Press the new keys' : 'Press the new keys. Esc cancels.') : 'Click, then press the new keys'}
        >
          {recording ? 'Press keys…' : <kbd>{comboLabel(keys)}</kbd>}
        </button>
        <button className="btn-link" onClick={() => setShortcut(id, null)} disabled={keys === null} title="Remove this shortcut">
          Off
        </button>
        <button className="btn-link" onClick={() => resetShortcut(id)} disabled={!changed} title={`Back to ${comboLabel(info.keys)}`}>
          Reset
        </button>
      </span>
    </div>
  )
}

const CLICK_ROWS: { action: ClickAction; title: string; text: string }[] = [
  { action: 'drillKey', title: 'Go to declaration', text: 'On a linked name: open the step that declares it.' },
  { action: 'usesKey', title: 'Find uses', text: 'On a linked name: list where it is used in the changes.' },
]

type Section = 'integrations' | 'machines' | 'skip' | 'flags' | 'keys' | 'text'

const SECTIONS: { id: Section; label: string; hint: string; icon: typeof PlugIcon }[] = [
  { id: 'integrations', label: 'Integrations', hint: 'Services the app reads from', icon: PlugIcon },
  { id: 'machines', label: 'Machines', hint: 'Where Claude sessions and checkouts live', icon: ServerIcon },
  { id: 'skip', label: 'Skip review', hint: 'Lines marked viewed for you', icon: SkipIcon },
  { id: 'flags', label: 'Feature flags', hint: 'Experimental features, off by default', icon: BeakerIcon },
  { id: 'keys', label: 'Key map', hint: 'Shortcuts and clicks you can change', icon: KeyIcon },
  { id: 'text', label: 'Text size', hint: 'One size for everything, and one per area', icon: TypographyIcon },
]

const SECTION_KEY = 'pr-review.settings-section'

const readSection = (): Section => {
  try {
    const stored = window.localStorage.getItem(SECTION_KEY)
    return SECTIONS.find((section) => section.id === stored)?.id ?? 'integrations'
  } catch {
    return 'integrations'
  }
}

export const SettingsDialog = ({ settings, onToggle, onClickKey, onClose, onSkipChanged }: Props) => {
  const [section, setSection] = useState<Section>(readSection)
  const choose = (next: Section) => {
    setSection(next)
    try {
      window.localStorage.setItem(SECTION_KEY, next)
    } catch {
      return
    }
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const current = SECTIONS.find((entry) => entry.id === section) ?? SECTIONS[0]
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog settings-dialog" role="dialog" aria-label="Settings" onClick={(event) => event.stopPropagation()}>
        <nav className="settings-nav" aria-label="Settings sections">
          <div className="settings-nav-title">Settings</div>
          {SECTIONS.map((entry) => (
            <button
              key={entry.id}
              className={`settings-nav-item${entry.id === section ? ' settings-nav-on' : ''}`}
              onClick={() => choose(entry.id)}
              aria-current={entry.id === section ? 'page' : undefined}
            >
              <entry.icon size={16} />
              {entry.label}
            </button>
          ))}
        </nav>
        <div className="settings-main">
          <header className="settings-head">
            <div>
              <h2>{current.label}</h2>
              <span className="muted">{current.hint}</span>
            </div>
            <button className="icon-button" onClick={onClose} aria-label="Close settings" title="Close (Esc)">
              <XIcon size={16} />
            </button>
          </header>
          <div className="settings-body">
            {section === 'integrations' && (
              <>
                <LinearAccess />
                <AutomaticToQa />
                <DevtestMailbox />
              </>
            )}
            {section === 'machines' && <Machines />}
            {section === 'skip' && <SkipReview onChanged={onSkipChanged} />}
            {section === 'flags' &&
              SETTINGS.map((info) => (
                <label className="settings-card settings-flag" key={info.key}>
                  <span>
                    <span className="setting-title">{info.title}</span>
                    <span className="setting-text">{info.description}</span>
                    <span className="setting-text muted">{info.note}</span>
                  </span>
                  <input className="switch" type="checkbox" role="switch" checked={settings[info.key]} onChange={() => onToggle(info.key)} />
                </label>
              ))}
            {section === 'text' && (
              <div className="settings-card">
                <div className="text-size-row">
                  <span className="setting-text muted">Changes apply right away. An area shows at "Everything" × its own size.</span>
                  <button className="btn" onClick={resetTextSizes} disabled={TEXT_SIZES.every(({ id }) => settings.textSizes[id] === 100)}>
                    Reset all
                  </button>
                </div>
                {TEXT_SIZES.map(({ id, title, text }) => {
                  const size = settings.textSizes[id]
                  const shown = id === 'all' ? size : Math.round((size * settings.textSizes.all) / 100)
                  return (
                    <div className="text-size-row" key={id}>
                      <span>
                        <span className="setting-title">{title}</span>
                        <span className="setting-text muted">{text}</span>
                      </span>
                      <span className="text-size-controls">
                        <button className="btn" onClick={() => setTextSize(id, size - TEXT_SIZE_STEP)} disabled={size <= TEXT_SIZE_MIN} aria-label={`Smaller text: ${title}`}>
                          −
                        </button>
                        <span className="text-size-value" title={id === 'all' ? undefined : `Shown at ${shown}% once "Everything" is counted in`}>
                          {size}%
                        </span>
                        <button className="btn" onClick={() => setTextSize(id, size + TEXT_SIZE_STEP)} disabled={size >= TEXT_SIZE_MAX} aria-label={`Bigger text: ${title}`}>
                          +
                        </button>
                        <button className="btn-link" onClick={() => setTextSize(id, 100)} disabled={size === 100}>
                          Reset
                        </button>
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
            {section === 'keys' && (
              <>
                <div className="settings-card shortcut-intro">
                  <span className="setting-text muted">
                    Click a shortcut, then press the new keys. A shortcut without ⌘, ⌃ or ⌥ is ignored while you type in a text box.
                  </span>
                  <button className="btn" onClick={resetShortcuts} disabled={Object.keys(settings.shortcuts).length === 0}>
                    Reset all
                  </button>
                </div>
                {SHORTCUT_GROUPS.map((group) => (
                  <div className="settings-card" key={group}>
                    <div className="setting-title">{group}</div>
                    {SHORTCUT_IDS.filter((id) => SHORTCUTS[id].group === group).map((id) => (
                      <ShortcutRow key={id} id={id} settings={settings} />
                    ))}
                  </div>
                ))}
                <div className="settings-card">
                  {CLICK_ROWS.map((row) => (
                    <label className="keymap-row" key={row.action}>
                      <span>
                        <span className="setting-title">{row.title}</span>
                        <span className="setting-text muted">{row.text}</span>
                      </span>
                      <select value={settings[row.action]} onChange={(event) => onClickKey(row.action, event.target.value as ClickKey)}>
                        {Object.entries(CLICK_KEYS).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <div className="setting-text muted">Picking a click the other action uses swaps the two.</div>
                </div>
                <div className="settings-card">
                  <div className="setting-title">Not changeable</div>
                  <dl className="settings-keys">
                    {FIXED_KEYS.map(([keys, what]) => [
                      <dt key={keys}>
                        <kbd>{keys}</kbd>
                      </dt>,
                      <dd key={`${keys}-text`}>{what}</dd>,
                    ])}
                  </dl>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
