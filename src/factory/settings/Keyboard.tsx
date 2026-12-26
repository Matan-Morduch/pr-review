import { useEffect, useState } from 'react'
import { type ClickAction, type ClickKey, CLICK_KEYS, resetShortcut, resetShortcuts, setClickKey, setShortcut, type Settings, useSettings } from '../../lib/settings'
import { clashesOf, comboFromEvent, comboLabel, comboOf, SHORTCUT_GROUPS, SHORTCUT_IDS, type ShortcutId, SHORTCUTS } from '../../lib/shortcuts'
import { Btn, Group, Label, Row } from '../ui/kit'
import { More } from './More'

const Shortcut = ({ id, settings }: { id: ShortcutId; settings: Settings }) => {
  const [recording, setRecording] = useState(false)
  const info = SHORTCUTS[id]
  const keys = comboOf(settings.shortcuts, id)
  const clashes = clashesOf(settings.shortcuts, id)
  useEffect(() => {
    if (!recording) return
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopImmediatePropagation()
      const pressed = comboFromEvent(event)
      if (!pressed) return
      const cancels = pressed.code === 'Escape' && !pressed.meta && !pressed.ctrl && !pressed.alt && !pressed.shift && id !== 'leaveFullScreen'
      if (!cancels) void setShortcut(id, pressed)
      setRecording(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording, id])
  return (
    <Row
      id={id}
      title={info.title}
      detail={info.text}
      why={clashes.length > 0 && <span className="sf-clash">■ Same keys as {clashes.map((other) => SHORTCUTS[other].title).join(', ')}. One press does both. Change one of them.</span>}
      actions={
        <>
          {recording && keys && (
            // The key button loses focus first, which ends the recording before a click would land.
            <Btn look="ghost" onMouseDown={(event) => event.preventDefault()} onClick={() => (setRecording(false), setShortcut(id, null))}>
              No shortcut
            </Btn>
          )}
          {!recording && id in settings.shortcuts && (
            <Btn look="ghost" onClick={() => resetShortcut(id)} title={`Back to ${comboLabel(info.keys)}`} aria-label={`Reset ${info.title}`}>
              Reset
            </Btn>
          )}
          <button type="button" className={recording ? 'sf-key recording' : 'sf-key'} aria-label={`Change ${info.title}, now ${comboLabel(keys)}`} onClick={() => setRecording(!recording)} onBlur={() => setRecording(false)}>
            {recording ? 'Press keys…' : comboLabel(keys)}
          </button>
        </>
      }
    />
  )
}

const CLICKS: { action: ClickAction; title: string; text: string }[] = [
  { action: 'drillKey', title: 'Go to where it is made', text: 'On a name with a line under it: open the step where it is made.' },
  { action: 'usesKey', title: 'Find uses', text: 'On a name with a line under it: list where the changes use it.' },
]

const FIXED: [string, string][] = [
  ['Esc', 'Close a dialog, a menu, the find bar or a comment box'],
  ['↵ / ⇧↵', 'Next / previous match, inside the find box'],
  ['⌘Z / ⇧⌘Z', 'Undo / redo your typing, inside a text box'],
]

const FIRST: readonly ShortcutId[] = ['palette', 'newWork', 'deskNext', 'nextStep', 'prevStep', 'commentLine', 'askLine', 'send']

export const Keyboard = () => {
  const { settings } = useSettings()
  // Two actions on the same key must be seen, so the list opens for it.
  const hasHiddenClash = SHORTCUT_IDS.some((id) => !FIRST.includes(id) && clashesOf(settings.shortcuts, id).length > 0)
  return (
    <>
      <Label>Keys</Label>
      <div className="sf-line">
        <p className="sf-muted sf-small">Click a key to record a new one. A shortcut without ⌘, ⌃ or ⌥ is ignored while you type.</p>
        <Btn look="ghost" aria-label="Reset all keys" disabled={Object.keys(settings.shortcuts).length === 0} onClick={resetShortcuts}>
          Reset all
        </Btn>
      </div>
      <Group label="The keys you need first">
        {FIRST.map((id) => (
          <Shortcut key={id} id={id} settings={settings} />
        ))}
      </Group>
      <More id="keys" label="all keys" forced={hasHiddenClash}>
        {SHORTCUT_GROUPS.filter((group) => SHORTCUT_IDS.some((id) => SHORTCUTS[id].group === group && !FIRST.includes(id))).map((group) => (
          <section className="sf-block" key={group}>
            <Label>{group}</Label>
            <Group label={group}>
              {SHORTCUT_IDS.filter((id) => SHORTCUTS[id].group === group && !FIRST.includes(id)).map((id) => (
                <Shortcut key={id} id={id} settings={settings} />
              ))}
            </Group>
          </section>
        ))}
        <Label>Clicks</Label>
        <Group label="Clicks">
          {CLICKS.map(({ action, title, text }) => (
            <Row
              key={action}
              title={title}
              detail={text}
              actions={
                <select aria-label={title} value={settings[action]} onChange={(event) => void setClickKey(action, event.target.value as ClickKey)}>
                  {Object.entries(CLICK_KEYS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              }
            />
          ))}
        </Group>
        <p className="sf-muted sf-small">Picking a click the other one uses swaps the two.</p>
        <Label>Always the same</Label>
        <Group label="Always the same">
          {FIXED.map(([keys, what]) => (
            <Row key={keys} title={what} actions={<span className="sf-muted">{keys}</span>} />
          ))}
        </Group>
      </More>
    </>
  )
}
