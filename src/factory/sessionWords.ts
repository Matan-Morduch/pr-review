export interface SessionSeen {
  hasSession: boolean
  loading: boolean
  machine: string
  down: boolean
  busyFor: string | null
  share: number | null
}

export const sessionWords = ({ hasSession, loading, machine, down, busyFor, share }: SessionSeen): string => {
  if (!hasSession) return `Claude · ${loading ? '…' : 'no session'}`
  if (down) return `Claude · ${machine} · down`
  return ['Claude', machine, busyFor === null ? 'free' : `busy ${busyFor}`, ...(share === null ? [] : [`${share}%`])].join(' · ')
}
