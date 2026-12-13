import { BellIcon } from '@primer/octicons-react'
import { useEffect, useRef, useState } from 'react'
import { useNotices } from '../lib/notices'
import { ActionButton } from './ActionButton'

const formatClock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

const LEVEL_ORDER = { error: 0, warning: 1, info: 2 } as const

export const NotificationCenter = () => {
  const notices = useNotices()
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
    if (notices.length === 0) setOpen(false)
  }, [notices.length])
  if (notices.length === 0) return null
  const sorted = [...notices].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
  const worst = sorted[0].level
  return (
    <div className="notice-center" ref={box}>
      {open && (
        <div className="notice-panel" role="dialog" aria-label="Notifications">
          <div className="notice-panel-head">Notifications</div>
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
        title={`${notices.length} notification${notices.length === 1 ? '' : 's'}: ${sorted.map((notice) => notice.title).join(' · ')}`}
        aria-label="Notifications"
        aria-expanded={open}
      >
        <BellIcon size={16} />
        <span className="notice-count">{notices.length}</span>
      </button>
    </div>
  )
}
