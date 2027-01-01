import { type FormEvent, useState } from 'react'
import { saveLinearKey } from '../../api'
import { messageOf } from '../settings/parts'
import { SlackAlerts } from '../settings/SlackAlerts'
import { Btn, Group, LinkBtn, Problem } from '../ui/kit'
import type { ClaudeTools, ToolState } from './claudeTools'
import { Checking, Continue, Frame, NeedsYou, Optional, Ready, SetupRow, type StepProps } from './parts'
import { useCheck } from './useCheck'

const LinearKey = ({ onSaved }: { onSaved: (name: string | null) => void }) => {
  const [key, setKey] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const connect = async () => {
    if (key.trim() === '' || saving) return
    setSaving(true)
    setProblem(null)
    try {
      onSaved((await saveLinearKey(key)).name)
    } catch (failure) {
      setProblem(messageOf(failure))
      setSaving(false)
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void connect()
  }
  return (
    <form className="su-key" onSubmit={submit}>
      <label htmlFor="su-linear">1. Make a key in Linear, under Settings › Security &amp; access › Personal API keys. 2. Paste it here.</label>
      <div className="su-key-line">
        <input id="su-linear" type="password" autoComplete="off" spellCheck={false} value={key} placeholder="lin_api_…" onChange={(event) => setKey(event.target.value)} />
        <Btn look="primary" disabled={key.trim() === ''} aria-busy={saving} busyText="Connecting…" onClick={connect}>
          Connect
        </Btn>
      </div>
      <Problem>{problem}</Problem>
      <span className="sf-muted sf-small">Kept only where the app runs. It is never shown again.</span>
    </form>
  )
}

const CONNECTORS = 'https://claude.ai/settings/connectors'
const helpFor = (tool: string, state: ToolState): string =>
  state === 'failed' ? `The ${tool} connection of your Claude Code does not answer. Look at ${tool} on claude.ai, with the account your Claude Code uses.` : `Connect ${tool} on claude.ai, with the account your Claude Code uses. Then check again.`

export const ConnectStep = ({ view, next }: StepProps) => {
  const check = useCheck<ClaudeTools>('/setup/claude-tools')
  const [name, setName] = useState<string | null>(null)
  const [isConnected, setConnected] = useState(false)
  const [helps, setHelps] = useState(false)
  const [channels, setChannels] = useState(false)
  const linear = view.linear || isConnected
  const tools = check.data
  const go = () => next({ linear: !linear, ...(tools ? { 'claude-linear': tools.linear !== 'connected', slack: tools.slack !== 'connected' } : {}) })
  const again = (
    <Btn onClick={check.again} busyText="Checking…">
      Check again
    </Btn>
  )
  return (
    <Frame
      title="Connect Linear and Slack"
      sub="Linear shows your tickets next to their pull requests. Slack is optional."
      video="connect"
      foot={
        linear ? (
          <Continue onClick={go} />
        ) : (
          <Btn look="ghost" onClick={go}>
            Skip for now
          </Btn>
        )
      }
    >
      <Group label="Connections">
        <SetupRow name="Linear" text={name ? `Connected as ${name}.` : 'Your tickets, sub-tickets and their status.'} end={linear ? <Ready /> : <NeedsYou />}>
          {!linear && (
            <LinearKey
              onSaved={(who) => {
                setName(who)
                setConnected(true)
              }}
            />
          )}
        </SetupRow>
        <SetupRow name="Linear for Claude" text="So Claude can read a ticket while it works. It uses the Linear connection of your Claude Code." end={tools ? tools.linear === 'connected' ? <Ready /> : <NeedsYou /> : check.error ? again : <Checking />}>
          {tools && tools.linear !== 'connected' && (
            <>
              <p>{helpFor('Linear', tools.linear)}</p>
              <div className="su-buttons">
                <LinkBtn href={CONNECTORS} external>
                  Open claude.ai
                </LinkBtn>
                {again}
              </div>
            </>
          )}
          {check.error && <Problem>{check.error}</Problem>}
        </SetupRow>
        <SetupRow
          name="Slack"
          text="For alerts and questions to teammates. The app has no Slack login: it uses the one of your Claude Code."
          end={
            tools?.slack === 'connected' ? (
              <Ready />
            ) : tools ? (
              <>
                <Optional />
                {!helps && <Btn onClick={() => setHelps(true)}>Set up</Btn>}
              </>
            ) : check.error ? (
              <Optional />
            ) : (
              <Checking />
            )
          }
        >
          {helps && tools && tools.slack !== 'connected' && (
            <>
              <p>{helpFor('Slack', tools.slack)}</p>
              <div className="su-buttons">
                <LinkBtn href={CONNECTORS} external>
                  Open claude.ai
                </LinkBtn>
                {again}
              </div>
            </>
          )}
        </SetupRow>
        <SetupRow
          name="Channels for alerts"
          text="Claude can read alert channels every hour. Without a channel this is off."
          end={
            <>
              <Optional />
              <Btn aria-expanded={channels} onClick={() => setChannels(!channels)}>
                {channels ? 'Hide channels' : 'Choose channels'}
              </Btn>
            </>
          }
        />
      </Group>
      {channels && (
        <section className="su-channels" aria-label="Channels for alerts">
          <SlackAlerts />
        </section>
      )}
    </Frame>
  )
}
