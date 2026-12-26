import { useCallback, useState } from 'react'

const KEY = 'pr-review.strip-open'

const read = (): string | null => {
  try {
    return window.sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** Whether "2 more" of the strip is open, for the PR of this tab. A reload keeps it; another PR starts closed. */
export const useStripOpen = (pr: string): [boolean, (open: boolean) => void] => {
  const [open, setOpen] = useState(() => pr !== '' && read() === pr)
  const change = useCallback(
    (next: boolean) => {
      setOpen(next)
      try {
        if (next) window.sessionStorage.setItem(KEY, pr)
        else window.sessionStorage.removeItem(KEY)
      } catch {
        return
      }
    },
    [pr],
  )
  return [open, change]
}
