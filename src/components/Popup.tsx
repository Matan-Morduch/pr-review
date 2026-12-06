import { type ReactNode, useEffect } from 'react'
import { useLockScroll } from '../lib/useLockScroll'

export const Popup = ({ title, kicker, onClose, children, foot }: { title: ReactNode; kicker?: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode }) => {
  useLockScroll(true)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('.lightbox')) return
      event.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return (
    <div className="dt-popup-shade" onClick={onClose}>
      <div className="dt-popup" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <header className="dt-popup-head">
          <div>
            {kicker && <div className="dt-bug-head">{kicker}</div>}
            <h3 className="dt-popup-title">{title}</h3>
          </div>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </header>
        <div className="dt-popup-body">{children}</div>
        {foot && <footer className="dt-popup-foot">{foot}</footer>}
      </div>
    </div>
  )
}
