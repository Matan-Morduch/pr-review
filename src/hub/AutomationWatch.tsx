import { useEffect, useRef } from 'react'
import { dismissAutomationNotice, fetchAutomationNotices } from '../api'
import { clearNotice, setNotice } from '../lib/notices'
import type { ServerNotice } from './automation'

const CHECK_EVERY_MS = 60_000

export const AutomationWatch = () => {
  const shown = useRef<string[]>([])
  useEffect(() => {
    const show = (notices: ServerNotice[]) => {
      for (const id of shown.current.filter((known) => !notices.some((notice) => notice.id === known))) clearNotice(id)
      shown.current = notices.map((notice) => notice.id)
      for (const notice of notices) {
        setNotice({
          id: notice.id,
          level: notice.level,
          title: notice.title,
          text: notice.text,
          actions: [
            {
              label: 'Open',
              run: () =>
                void dismissAutomationNotice(notice.id)
                  .catch(() => undefined)
                  .then(() => window.location.assign(notice.link)),
            },
            { label: 'Seen', run: () => void dismissAutomationNotice(notice.id).then((answer) => show(answer.notices)).catch(() => undefined) },
          ],
        })
      }
    }
    const check = () => {
      if (document.visibilityState !== 'visible') return
      fetchAutomationNotices()
        .then((answer) => show(answer.notices))
        .catch(() => undefined)
    }
    check()
    const timer = window.setInterval(check, CHECK_EVERY_MS)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return null
}
