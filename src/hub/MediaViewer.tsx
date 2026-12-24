import { useEffect, useState } from 'react'
import { isVideo, type Media, mediaUrl } from './devtest'

export const MediaThumb = ({ jobId, media, onOpen, size = 'small' }: { jobId: string; media: Media; onOpen: () => void; size?: 'small' | 'large' }) => (
  <button
    type="button"
    className={`media-thumb media-thumb-${size}`}
    title={media.caption || media.file}
    onClick={(event) => {
      event.stopPropagation()
      onOpen()
    }}
  >
    {isVideo(media.file) ? (
      <span className="media-video-thumb">
        <video src={`${mediaUrl(jobId, media.file)}#t=0.5`} preload="metadata" muted />
        <span className="media-play" aria-hidden="true">
          ▶
        </span>
      </span>
    ) : (
      <img src={mediaUrl(jobId, media.file)} alt={media.caption || media.file} loading="lazy" />
    )}
  </button>
)

export const MediaStrip = ({ jobId, media, limit = 6 }: { jobId: string; media: Media[]; limit?: number }) => {
  const [open, setOpen] = useState<number | null>(null)
  if (media.length === 0) return null
  return (
    <div className="media-strip">
      {media.slice(0, limit).map((entry, position) => (
        <MediaThumb key={entry.file} jobId={jobId} media={entry} onOpen={() => setOpen(position)} />
      ))}
      {media.length > limit && (
        <button type="button" className="media-more" onClick={() => setOpen(limit)}>
          +{media.length - limit}
        </button>
      )}
      {open !== null && <Lightbox jobId={jobId} media={media} start={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

// A picture may name its own job, so one viewer can flip through the pictures of several runs.
export const Lightbox = ({ jobId, media, start, onClose }: { jobId: string; media: (Media & { jobId?: string })[]; start: number; onClose: () => void }) => {
  const [at, setAt] = useState(start)
  const current = media[Math.min(at, media.length - 1)]
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
      if (event.key === 'ArrowRight') setAt((position) => Math.min(media.length - 1, position + 1))
      if (event.key === 'ArrowLeft') setAt((position) => Math.max(0, position - 1))
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [media.length, onClose])
  if (!current) return null
  const job = current.jobId ?? jobId
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="Pictures and videos" onClick={onClose}>
      <div className="lightbox-body" onClick={(event) => event.stopPropagation()}>
        <div className="lightbox-media">
          {isVideo(current.file) ? <video key={`${job}/${current.file}`} src={mediaUrl(job, current.file)} controls autoPlay /> : <img src={mediaUrl(job, current.file)} alt={current.caption || current.file} />}
        </div>
        <div className="lightbox-foot">
          <button className="btn" disabled={at === 0} data-repeat onClick={() => setAt(at - 1)} aria-label="Previous">
            ‹
          </button>
          <span className="lightbox-caption">
            {current.caption || current.file}
            <span className="muted">
              {' '}
              · {at + 1} of {media.length}
            </span>
          </span>
          <button className="btn" disabled={at >= media.length - 1} data-repeat onClick={() => setAt(at + 1)} aria-label="Next">
            ›
          </button>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
