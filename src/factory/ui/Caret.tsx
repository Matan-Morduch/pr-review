import { ChevronDownIcon, ChevronRightIcon } from '@primer/octicons-react'

// Drawn, because the ▾ of the system font is only a dot on a Mac. The name of the button says what it does.
export const Caret = ({ open = true }: { open?: boolean }) => (
  <span className="sf-caret" aria-hidden="true">
    {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
  </span>
)
