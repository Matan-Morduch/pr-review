import { useState } from 'react'
import type { WorkKindName } from '../itemTypes'
import { Caret } from '../ui/Caret'
import { Menu } from '../ui/kit'
import { type MenuEntry, splitMenu } from './menuEntries'
import './itemMenu.css'

const line = ({ id, label, href, run }: MenuEntry) =>
  href ? (
    <a key={id} href={href}>
      {label}
    </a>
  ) : (
    <button key={id} type="button" onClick={() => void run?.()}>
      {label}
    </button>
  )

// Its own part, so it is closed again each time the menu opens.
const More = ({ entries }: { entries: MenuEntry[] }) => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <hr />
      <button
        type="button"
        className="sf-menu-more"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation()
          setOpen(!open)
        }}
      >
        More <Caret open={open} />
      </button>
      {open && entries.map(line)}
    </>
  )
}

export const ItemMenu = ({ kind, entries }: { kind: WorkKindName; entries: MenuEntry[] }) => {
  const { shown, more } = splitMenu(kind, entries)
  return (
    <Menu label="More for this item">
      {shown.flatMap((entry) => (entry.id === 'close' ? [<hr key="line" />, line(entry)] : [line(entry)]))}
      {more.length > 0 && <More entries={more} />}
    </Menu>
  )
}
