import { type WorkView, updateWork } from '../../api'
import { buildingSlices } from '../itemWork'
import { sliceWord } from '../../lib/prTitle'
import { AT_ONCE_CHOICES, type AtOnce as Choice } from '../../work/work'
import { saveOr } from '../settings/parts'

export const atOnceNote = (atOnce: Choice, building: readonly string[]): string => {
  const now = building.length === 0 ? 'none building now' : `${building.map(sliceWord).join(', ')} building now`
  return atOnce === 'fit' ? `As many as the machines have room for · ${now}` : `${building.length} of ${atOnce} used · ${now}`
}

export const AtOnce = ({ work, saved }: { work: WorkView; saved: () => unknown }) => {
  const atOnce = work.launch?.parallel ?? 'fit'
  const choices = AT_ONCE_CHOICES.includes(atOnce) ? AT_ONCE_CHOICES : [...AT_ONCE_CHOICES, atOnce]
  return (
    <div className="sf-at-once">
      <label>
        <b>Parts at once</b>
        <select aria-label="Parts at once" value={String(atOnce)} onChange={async (event) => (await saveOr(updateWork(work.id, { atOnce: event.target.value === 'fit' ? 'fit' : Number(event.target.value) }))) && saved()}>
          {choices.map((choice) => (
            <option key={choice} value={String(choice)}>
              {choice === 'fit' ? 'As many as have room' : choice}
            </option>
          ))}
        </select>
      </label>
      <span className="sf-muted">{atOnceNote(atOnce, buildingSlices(work))}</span>
    </div>
  )
}
