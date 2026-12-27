import { useState } from 'react'
import { saveRepoFolder } from '../../api'
import { repoFolderFrom } from '../../hub/machineSettings'
import { Field, FormSheet } from '../settings/parts'
import { Btn, Group, Trouble } from '../ui/kit'
import { type ComputerFacts, computerRows, firstName, headline, waitingFor } from './computer'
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

const NAMES = ['GitHub', 'Claude Code', 'Repo folder', 'Runs on']

export const ComputerStep = ({ view, next }: StepProps) => {
  const check = useCheck<ComputerFacts>('/setup/computer')
  const [choosing, setChoosing] = useState(false)
  const { place } = view
  const rows = check.data ? computerRows(check.data, place) : null
  const waits = rows && waitingFor(rows)
  const name = firstName(view.owner ?? check.data?.gh.name ?? null)
  const machine = place.kind === 'mac' ? 'this Mac' : place.machine
  const isReady = rows !== null && waits === null
  return (
    <Frame
      title={name ? `Welcome, ${name}` : 'Welcome'}
      sub={rows ? headline(rows, place) : check.error ? `The app could not check ${machine}.` : `The app checks ${machine}. This takes a few seconds.`}
      video="app-in-one-minute"
      foot={
        isReady ? (
          <Continue onClick={() => next({ computer: false })} />
        ) : (
          <>
            {waits && <span className="sf-muted">{waits}</span>}
            <Btn look="ghost" onClick={() => next({ computer: true })}>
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
                    <Btn look="primary" onClick={check.again} busyText="Checking…">
                      Check again
                    </Btn>
                  </Command>
                </>
              )}
            </SetupRow>
          ))}
        </Group>
      )}
      {choosing && <RepoFolder machine={place.machine} now={check.data?.chosenFolder ?? check.data?.repoFolder ?? ''} onSaved={check.again} onClose={() => setChoosing(false)} />}
    </Frame>
  )
}
