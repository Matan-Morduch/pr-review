import { useState } from 'react'
import { fetchQaCreators, type QaSettings, saveQaCreators } from '../../api'
import { qaText } from '../qaRule'
import { Btn, Loading, Sheet, Trouble } from '../ui/kit'
import { saveOr, useLoaded } from './parts'

const QaPeople = ({ qa, onSaved }: { qa: QaSettings; onSaved: (qa: QaSettings) => void }) => {
  const [search, setSearch] = useState('')
  const ids = qa.chosen.map((user) => user.id)
  const term = search.trim().toLowerCase()
  const found = term ? qa.users.filter((user) => !ids.includes(user.id) && user.name.toLowerCase().includes(term)).slice(0, 8) : []
  const save = (next: string[]) => saveOr(saveQaCreators(next).then(onSaved)).then((saved) => saved && setSearch(''))
  return (
    <div className="sf-people">
      <div className="sf-chips">
        {qa.chosen.map((user) => (
          <span className="sf-chip" key={user.id}>
            {user.name}{' '}
            <Btn look="ghost" className="sf-x" aria-label={`Remove ${user.name}`} onClick={() => save(ids.filter((id) => id !== user.id))}>
              ×
            </Btn>
          </span>
        ))}
        {qa.chosen.length === 0 && <span className="sf-muted">Nobody yet: every checked bug moves to Done.</span>}
      </div>
      <input aria-label="Find a Linear user" placeholder={qa.users.length > 0 ? 'Add a person: type a name' : 'Connect Linear to pick people'} disabled={qa.users.length === 0} value={search} spellCheck={false} onChange={(event) => setSearch(event.target.value)} />
      {found.length > 0 && (
        <div className="sf-chips">
          {found.map((user) => (
            <Btn key={user.id} onClick={() => save([...ids, user.id])}>
              + {user.name}
            </Btn>
          ))}
        </div>
      )}
    </div>
  )
}

const PeopleSheet = ({ onSaved, onClose }: { onSaved: () => unknown; onClose: () => void }) => {
  const qa = useLoaded(fetchQaCreators)
  return (
    <Sheet title="Whose bugs go to Ready for QA?" onClose={onClose}>
      <p className="sf-muted">When the check of a fix passes, a bug opened by one of these people goes to Ready for QA. Every other bug goes to Done. This is the same for all projects.</p>
      {qa.data ? (
        <QaPeople
          qa={qa.data}
          onSaved={(next) => {
            qa.setData(next)
            void onSaved()
          }}
        />
      ) : qa.error ? (
        <Trouble error={qa.error} />
      ) : (
        <Loading>Reading the people from Linear…</Loading>
      )}
    </Sheet>
  )
}

// Stands under the action that moves the tickets.
export const QaRule = ({ people, onSaved }: { people: readonly string[]; onSaved: () => unknown }) => {
  const [open, setOpen] = useState(false)
  return (
    <div className="sf-row-detail">
      {qaText(people)}{' '}
      <button type="button" className="apt-promote" aria-label="Change whose bugs go to Ready for QA" onClick={() => setOpen(true)}>
        Change
      </button>
      {open && <PeopleSheet onSaved={onSaved} onClose={() => setOpen(false)} />}
    </div>
  )
}
