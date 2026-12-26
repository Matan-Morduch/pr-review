import { Caret } from '../ui/Caret'
import { Menu } from '../ui/kit'
import { SHOW, type Show } from './workList'

export const ShowMenu = ({ show, onShow }: { show: Show; onShow: (show: Show) => void }) => (
  <Menu
    label={`Show: ${SHOW[show]}`}
    trigger={
      <span className="sf-show">
        {SHOW[show]} <Caret />
      </span>
    }
  >
    {(Object.keys(SHOW) as Show[]).map((value) => (
      <button key={value} type="button" aria-pressed={value === show} onClick={() => onShow(value)}>
        {SHOW[value]}
      </button>
    ))}
  </Menu>
)
