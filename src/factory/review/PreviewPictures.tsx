import { useState } from 'react'
import { Lightbox, MediaThumb } from '../../hub/MediaViewer'
import type { GalleryPicture } from '../../hub/previewTest'

const SHOWN = 8

/** Every picture of the run in one strip, each captioned with the line it proves; one viewer flips through them all. */
export const PreviewPictures = ({ pictures }: { pictures: GalleryPicture[] }) => {
  const [open, setOpen] = useState<number | null>(null)
  if (pictures.length === 0) return null
  return (
    <div className="pt-gallery" aria-label="Pictures of the changes">
      <b>Pictures of the changes ({pictures.length})</b>
      <div className="media-strip">
        {pictures.slice(0, SHOWN).map((picture, position) => (
          <MediaThumb key={`${picture.line}/${picture.jobId}/${picture.file}`} jobId={picture.jobId} media={picture} onOpen={() => setOpen(position)} />
        ))}
        {pictures.length > SHOWN && (
          <button type="button" className="media-more" onClick={() => setOpen(SHOWN)}>
            +{pictures.length - SHOWN}
          </button>
        )}
      </div>
      {open !== null && <Lightbox jobId={pictures[0].jobId} media={pictures} start={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
