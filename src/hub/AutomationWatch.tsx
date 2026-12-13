import { useEffect, useRef } from 'react'
import { dismissAutomationNotice, fetchAutomationNotices } from '../api'
import { clearNotice, setNotice } from '../lib/notices'
import { watchTopics } from '../lib/stream/useTopic'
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
    const check = () =>
      fetchAutomationNotices()
        .then((answer) => show(answer.notices))
        .catch(() => undefined)
    return watchTopics(['automation', 'jobs'], check, { downMs: CHECK_EVERY_MS })
  }, [])
  return null
}
