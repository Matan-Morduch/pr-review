import { ChevronDownIcon, ChevronUpIcon, XIcon } from '@primer/octicons-react'
import { keyHint, keyPressed } from '../lib/settings'
import { useCallback, useEffect, useRef, useState } from 'react'
import { canHighlight, clearFind, findRanges, paintFind, revealRange } from '../lib/find'

const SEARCH_DELAY_MS = 120

export const FindBar = () => {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(0)
  const [current, setCurrent] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const ranges = useRef<Range[]>([])
  const currentRef = useRef(0)

  const show = useCallback((position: number, reveal: boolean) => {
    const total = ranges.current.length
    const next = total === 0 ? 0 : ((position % total) + total) % total
    currentRef.current = next
    setCurrent(next)
    paintFind(ranges.current, next)
    if (reveal && ranges.current[next]) revealRange(ranges.current[next])
  }, [])

  const search = useCallback(
    (text: string, reveal: boolean) => {
      const root = document.querySelector('.app')
      ranges.current = root && text ? findRanges(root, text) : []
      setCount(ranges.current.length)
      show(Math.min(currentRef.current, Math.max(ranges.current.length - 1, 0)), reveal)
    },
    [show],
  )

  const close = useCallback(() => {
    setOpen(false)
    ranges.current = []
    clearFind()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (keyPressed('find', event, 'always')) {
        event.preventDefault()
        const selected = window.getSelection()?.toString().trim() ?? ''
        if (selected && !selected.includes('\n')) setQuery(selected)
        setOpen(true)
        window.requestAnimationFrame(() => input.current?.select())
        return
      }
      if (!open) return
      const step = keyPressed('findNext', event, 'always') ? 1 : keyPressed('findPrev', event, 'always') ? -1 : 0
      if (step !== 0) {
        event.preventDefault()
        show(currentRef.current + step, true)
      }
      if (event.key === 'Escape') {
        event.stopPropagation()
        close()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, show, close])

  useEffect(() => {
    if (!open) return
    currentRef.current = 0
    const timer = window.setTimeout(() => search(query, true), SEARCH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [open, query, search])

  useEffect(() => {
    if (!open || !query) return
    const root = document.querySelector('.app')
    if (!root) return
    let timer = 0
    const observer = new MutationObserver((records) => {
      if (records.every((record) => record.target instanceof Element && record.target.closest('.find-bar'))) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => search(query, false), SEARCH_DELAY_MS)
    })
    observer.observe(root, { childList: true, subtree: true, characterData: true })
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
    }
  }, [open, query, search])

  if (!open) return null
  return (
    <div className="find-bar" role="search">
      <input
        ref={input}
        autoFocus
        value={query}
        placeholder="Find on this page"
        aria-label="Find on this page"
        spellCheck={false}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') show(currentRef.current + (event.shiftKey ? -1 : 1), true)
        }}
      />
      <span className="find-count">
        {!canHighlight() ? 'not supported here' : query === '' ? '' : count === 0 ? 'no matches' : `${current + 1} of ${count}`}
      </span>
      <button className="icon-button" data-repeat onClick={() => show(currentRef.current - 1, true)} disabled={count === 0} title={`Previous (⇧↵${keyHint('findPrev').replace(' (', ' or ').replace(')', '')})`} aria-label="Previous match">
        <ChevronUpIcon size={16} />
      </button>
      <button className="icon-button" data-repeat onClick={() => show(currentRef.current + 1, true)} disabled={count === 0} title={`Next (↵${keyHint('findNext').replace(' (', ' or ').replace(')', '')})`} aria-label="Next match">
        <ChevronDownIcon size={16} />
      </button>
      <button className="icon-button" onClick={close} title="Close (Esc)" aria-label="Close find">
        <XIcon size={16} />
      </button>
    </div>
  )
}
