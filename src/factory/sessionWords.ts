export interface SessionSeen {
  hasSession: boolean
  loading: boolean
  machine: string
  down: boolean
  busyFor: string | null
  share: number | null
  sideRun?: string | null
}

export const sessionWords = ({ hasSession, loading, machine, down, busyFor, share, sideRun }: SessionSeen): string => {
  if (!hasSession) return `Claude · ${loading ? '…' : sideRun ? `${sideRun} on ${machine}` : 'not started'}`
  if (down) return `Claude · ${machine} · down`
  return ['Claude', machine, busyFor === null ? 'free' : `busy ${busyFor}`, ...(share === null ? [] : [`${share}% full`])].join(' · ')
}
