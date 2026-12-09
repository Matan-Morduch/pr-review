import { type ReactNode, useEffect, useRef, useState } from 'react'

const NEAR_PX = 2000

interface Props {
  index: number
  path: string
  height: number
  children: () => ReactNode
}

export const LazyFile = ({ index, path, height, children }: Props) => {
  const [near, setNear] = useState(false)
  const holder = useRef<HTMLElement>(null)
  useEffect(() => {
    const element = holder.current
    if (near || !element) return
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setNear(true), { rootMargin: `${NEAR_PX}px 0px` })
    observer.observe(element)
    return () => observer.disconnect()
  }, [near])
  if (near) return <>{children()}</>
  return (
    <section ref={holder} className="file file-placeholder" id={`file-${index}`} data-path={path} style={{ height }} aria-busy="true">
      <header className="file-header">
        <span className="file-path-wrap">
          <span className="file-path">{path}</span>
          <span className="file-path-full" role="tooltip">
            {path}
          </span>
        </span>
      </header>
    </section>
  )
}
