import { type ReactNode, useEffect } from 'react'
import { useLockScroll } from '../lib/useLockScroll'

interface Props {
  title: ReactNode
  subtitle?: ReactNode
  kicker?: ReactNode
  onClose: () => void
  children: ReactNode
  foot?: ReactNode
}

export const Popup = ({ title, subtitle, kicker, onClose, children, foot }: Props) => {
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
    <div className="ap-shade" onClick={onClose}>
      <div className="ap-sheet" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <header className="ap-head">
          <div className="ap-head-text">
            {kicker && <div className="ap-tags">{kicker}</div>}
            <h3 className="ap-title">{title}</h3>
            {subtitle && <div className="ap-subtitle">{subtitle}</div>}
          </div>
          <button className="ap-close" onClick={onClose} aria-label="Close" title="Close (Esc)">
            ✕
          </button>
        </header>
        <div className="ap-body">{children}</div>
        {foot && <footer className="ap-foot">{foot}</footer>}
      </div>
    </div>
  )
}

export const Group = ({ title, children, className }: { title?: ReactNode; children: ReactNode; className?: string }) => (
  <section className="ap-group-wrap">
    {title && <h4 className="ap-group-title">{title}</h4>}
    <div className={className ? `ap-group ${className}` : 'ap-group'}>{children}</div>
  </section>
)
