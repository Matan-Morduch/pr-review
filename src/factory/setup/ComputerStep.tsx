import { type ReactNode, useState } from 'react'
import { saveRepoFolder } from '../../api'
import { repoFolderFrom } from '../../hub/machineSettings'
import { Field, FormSheet, messageOf } from '../settings/parts'
import { useMachines } from '../../lib/machines'
import { call } from '../shell/api'
import { SignInButton } from '../signin/SignIn'
import { Btn, Group, Pill, Problem, Trouble } from '../ui/kit'
import { bugSkillsText, type ComputerFacts, computerRows, firstName, headline, type SkillsState, waitingFor } from './computer'
import { Checking, Command, Continue, Frame, NeedsYou, Ready, SetupRow, type StepProps } from './parts'
import { useCheck } from './useCheck'

const RepoFolder = ({ machine, now, onSaved, onClose }: { machine: string; now: string; onSaved: () => Promise<unknown>; onClose: () => void }) => {
  const [folder, setFolder] = useState(now)
  const typed = folder.trim()
  return (
    <FormSheet title="Repo folder" saveText={typed ? 'Use this folder' : 'Let the app look'} canSave={typed === '' || repoFolderFrom(typed) !== null} onSave={() => saveRepoFolder(machine, typed || null).then(onSaved)} onClose={onClose}>
      <Field label={`Folder on ${machine}`} note="The whole path of your clone, like ~/Projects/mono. Leave it empty to let the app look for it. Claude never works in this folder.">
        <input autoFocus spellCheck={false} autoCapitalize="none" value={folder} placeholder="~/mono" onChange={(event) => setFolder(event.target.value)} />
      </Field>
    </FormSheet>
  )
}

const NAMES = ['GitHub', 'Claude Code', 'Repo folder', 'Runs on', 'Bug skills']

const SKILLS_PILL: Record<SkillsState, ReactNode> = { there: <Ready />, missing: <Pill>Will be added</Pill>, failed: <Pill tone="stopped">Not added</Pill> }

export const ComputerStep = ({ view, next }: StepProps) => {
  const check = useCheck<ComputerFacts>('/setup/computer')
  const [choosing, setChoosing] = useState(false)
  const { place } = view
  const { defaultMachine } = useMachines()
  const rows = check.data ? computerRows(check.data, place) : null
  const waits = rows && waitingFor(rows)
  const name = firstName(view.owner ?? check.data?.gh.name ?? null)
  const machine = place.kind === 'mac' ? 'this Mac' : place.machine
  const [skills, setSkills] = useState<{ isAdded: boolean; problem: string | null }>({ isAdded: false, problem: null })
  const skillsState: SkillsState = skills.isAdded || !check.data?.missingSkills.length ? 'there' : skills.problem ? 'failed' : 'missing'
  const addSkills = async (): Promise<boolean> => {
    try {
      await call('/setup/bug-skills', {})
      setSkills({ isAdded: true, problem: null })
      return true
    } catch (failure) {
      setSkills({ isAdded: false, problem: messageOf(failure) })
      return false
    }
  }
  // A failure is said on the page first; the next press goes on without them.
  const go = async (skipped: boolean) => {
    if (skillsState === 'missing' && !(await addSkills())) return
    await next({ computer: skipped })
  }
  const isReady = rows !== null && waits === null
  return (
    <Frame
      title={name ? `Welcome, ${name}` : 'Welcome'}
      sub={rows ? headline(rows, place) : check.error ? `The app could not check ${machine}.` : `The app checks ${machine}. This takes a few seconds.`}
      video="app-in-one-minute"
      foot={
        isReady ? (
          <Continue onClick={() => go(false)} />
        ) : (
          <>
            {waits && <span className="sf-muted">{waits}</span>}
            <Btn look="ghost" onClick={() => go(true)}>
              Continue anyway
            </Btn>
          </>
        )
      }
    >
      <Trouble title={`${place.machine} does not answer.`} error={check.error}>
        <Btn onClick={check.again} busyText="Checking…">
          Check again
        </Btn>
      </Trouble>
      {!check.error && (
        <Group label="What the app needs">
          {!rows && NAMES.map((one) => <SetupRow key={one} name={one} text="…" end={<Checking />} />)}
          {rows?.map((row) => (
            <SetupRow
              key={row.id}
              name={row.name}
              text={row.text}
              end={
                <>
                  {row.fix ? <NeedsYou /> : <Ready />}
                  {row.id === 'repo' && <Btn onClick={() => setChoosing(true)}>Change</Btn>}
                </>
              }
            >
              {row.fix && (
                <>
                  <p>{row.fix.text}</p>
                  <Command text={row.fix.command}>
                    {row.fix.signIn && <SignInButton look="primary" kind={row.fix.signIn} machine={defaultMachine} machineName={machine} onDone={check.again} />}
                    <Btn look={row.fix.signIn ? undefined : 'primary'} onClick={check.again} busyText="Checking…">
                      Check again
                    </Btn>
                  </Command>
                </>
              )}
            </SetupRow>
          ))}
          {rows && (
            <SetupRow name="Bug skills" text={bugSkillsText(skillsState, place)} end={SKILLS_PILL[skillsState]}>
              {skills.problem && (
                <>
                  <Problem>{skills.problem}</Problem>
                  <p>You can go on without them: Claude takes the same steps itself.</p>
                  <div className="su-buttons">
                    <Btn busyText="Adding…" onClick={addSkills}>
                      Try again
                    </Btn>
                  </div>
                </>
              )}
            </SetupRow>
          )}
        </Group>
      )}
      {choosing && <RepoFolder machine={place.machine} now={check.data?.chosenFolder ?? check.data?.repoFolder ?? ''} onSaved={check.again} onClose={() => setChoosing(false)} />}
    </Frame>
  )
}
