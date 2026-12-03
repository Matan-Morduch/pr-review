import { useEffect } from 'react'

export const useLockScroll = (active: boolean) => {
  useEffect(() => {
    if (!active) return
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = before
    }
  }, [active])
}
