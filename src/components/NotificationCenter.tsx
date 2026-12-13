import { BellIcon } from '@primer/octicons-react'
import { useEffect, useRef, useState } from 'react'
import { useNotices } from '../lib/notices'
import { coveredNotice, deskKeyOfRow, deskSigOf, needsYouOf } from '../factory/inboxDesk'
import { markDesk, useInbox } from '../hub/useDesk'
import { openPage } from '../lib/pageHistory'
import { ActionButton } from './ActionButton'

const formatClock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

const LEVEL_ORDER = { error: 0, warning: 1, info: 2 } as const

export const NotificationCenter = () => {
  const inbox = useInbox()
  const blocked = inbox?.blocked ?? []
  const notices = useNotices().filter((notice) => !coveredNotice(notice.id, blocked))
  const empty = blocked.length === 0 && notices.length === 0
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
    }
    const onPress = (event: MouseEvent) => {
      if (event.target instanceof Node && !box.current?.contains(event.target)) setOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onPress)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onPress)
    }
  }, [open])
  useEffect(() => {
    if (empty) setOpen(false)
  }, [empty])
  if (empty) return null
  const sorted = [...notices].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
  const worst = blocked.some((row) => row.tone === 'stopped') ? 'error' : blocked.length > 0 ? 'warning' : sorted[0].level
  const rows = needsYouOf(blocked)
  return (
    <div className="notice-center" ref={box}>
      {open && (
        <div className="notice-panel" role="dialog" aria-label="Notifications">
          {rows.length > 0 && <div className="notice-panel-head">Blocked on you · {rows.length}</div>}
          {blocked.map((row, at) => (
            <div className={`notice notice-${row.tone === 'stopped' ? 'error' : 'warning'}`} key={row.key}>
              <div className="notice-title">
                <strong>
                  {row.shape} {row.title}
                </strong>
              </div>
              <div className="notice-text">{row.detail}</div>
              <div className="muted notice-detail">{row.why}</div>
              <div className="notice-actions">
                <button
                  className="btn"
                  onClick={() => {
                    setOpen(false)
                    openPage(rows[at].href)
                  }}
                >
                  {rows[at].action}
                </button>
                <ActionButton className="btn" title="Hidden until something about it changes" onClick={() => markDesk({ key: deskKeyOfRow(row), action: 'done', sig: deskSigOf(row) })}>
                  Clear
                </ActionButton>
              </div>
            </div>
          ))}
          {sorted.length > 0 && <div className="notice-panel-head">Notices</div>}
          {sorted.map((notice) => (
            <div className={`notice notice-${notice.level}`} key={notice.id}>
              <div className="notice-title">
                <strong>{notice.title}</strong>
                <span className="file-spacer" />
                <span className="muted notice-since">since {formatClock(notice.since)}</span>
              </div>
              {notice.text && <div className="notice-text">{notice.text}</div>}
              {notice.detail && <div className="muted notice-detail">{notice.detail}</div>}
              {notice.actions && notice.actions.length > 0 && (
                <div className="notice-actions">
                  {notice.actions.map((action) => (
                    <ActionButton className="btn" key={action.label} onClick={action.run} disabled={action.disabled}>
                      {action.label}
                    </ActionButton>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <button
        className={`notice-bell notice-bell-${worst}`}
        onClick={() => setOpen((shown) => !shown)}
        title={[...blocked.map((row) => row.title), ...sorted.map((notice) => notice.title)].join(' · ')}
        aria-label="Notifications"
        aria-expanded={open}
      >
        <BellIcon size={16} />
        {blocked.length > 0 && <span className="notice-count">{blocked.length}</span>}
      </button>
    </div>
  )
}
