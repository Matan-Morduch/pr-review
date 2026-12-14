import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchMachineStatuses, type MachineStatus } from '../api'
import { publishMachineStatuses } from '../lib/machinesDown'
import { clearNotice, setNotice } from '../lib/notices'
import { useTopic } from '../lib/stream/useTopic'
import { copyText } from '../lib/copyText'

const CHECK_EVERY_MS = 60_000
const CHECK_WHEN_DOWN_MS = 10_000
const LOGIN_COMMAND = '~/.local/bin/vm-login'
const WHAT_WAITS = 'Reviewing goes on as usual: marks and comments are saved by the app. Claude runs, sessions and drill-in on this machine wait. Work already running there continues and is picked up after.'

const noticeId = (id: string) => `machine:${id}`
const UPDATES_NOTICE = 'machine:updates'

export const VmWatch = () => {
  const [statuses, setStatuses] = useState<MachineStatus[]>([])
  const [notices, setNotices] = useState<string[]>([])
  const [checking, setChecking] = useState(false)
  const [copied, setCopied] = useState(false)
  const running = useRef(false)
  const noticed = useRef<string[]>([])
  const check = useCallback((fresh: boolean) => {
    if (running.current) return
    running.current = true
    setChecking(true)
    return fetchMachineStatuses(fresh)
      .then((answer) => {
        setStatuses(answer.statuses)
        publishMachineStatuses(answer.statuses)
        setNotices(answer.notices ?? [])
      })
      .catch(() => undefined)
      .finally(() => {
        running.current = false
        setChecking(false)
      })
  }, [])
  const down = statuses.some((status) => status.state !== 'ok')
  useEffect(() => {
    const onFocus = () => check(true)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onFocus)
    }
  }, [check])
  const recheck = useCallback(() => check(false), [check])
  useTopic(['machines'], recheck, { downMs: down ? CHECK_WHEN_DOWN_MS : CHECK_EVERY_MS })
  useEffect(() => {
    const failing = statuses.filter((status) => status.state !== 'ok')
    for (const id of noticed.current.filter((known) => !failing.some((status) => noticeId(status.id) === known))) clearNotice(id)
    noticed.current = failing.map((status) => noticeId(status.id))
    const copy = () =>
      void copyText(LOGIN_COMMAND).then(() => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1500)
      })
    const again = { label: checking ? 'Checking…' : 'Check again', run: () => check(true), disabled: checking }
    for (const status of failing) {
      if (status.state === 'rebooting') {
        setNotice({ id: noticeId(status.id), level: 'error', title: `${status.name} is stuck in a reboot`, text: status.detail.slice(0, 240), detail: WHAT_WAITS, actions: [again] })
        continue
      }
      setNotice(
        status.state === 'login'
          ? {
              id: noticeId(status.id),
              level: 'error',
              title: `Not connected to ${status.name}: the gcloud login expired`,
              text: `Run ${LOGIN_COMMAND} in a terminal.`,
              detail: WHAT_WAITS,
              actions: [{ label: copied ? 'Copied' : 'Copy command', run: copy }, again],
            }
          : { id: noticeId(status.id), level: 'error', title: `Not connected to ${status.name}`, text: status.detail.slice(0, 200) || 'It does not answer.', detail: WHAT_WAITS, actions: [again] },
      )
    }
  }, [statuses, checking, copied, check])
  useEffect(() => {
    if (notices.length === 0) clearNotice(UPDATES_NOTICE)
    else setNotice({ id: UPDATES_NOTICE, level: 'info', title: 'homebox needs a reboot for updates', text: notices[0] ?? '' })
  }, [notices])
  return null
}
