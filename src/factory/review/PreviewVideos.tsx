import { mediaUrl } from '../../hub/devtest'
import { lengthWords, VIDEO_LABEL, type VideosShown } from '../../hub/previewVideos'
import { Btn, LinkBtn } from '../ui/kit'

interface Props {
  shown: VideosShown | null
  // The PR is open and this is its latest commit, so its preview can be recorded.
  canMake: boolean
  onMake: () => unknown
  onStop: () => unknown
}

const HINT = 'Claude walks the feature on the preview and records it with a voice: once with the flag on, once with it off. It does not block Merge.'

/** The two videos of a finished test, first on the tab: what is new, and the same screens with the flag off. */
export const PreviewVideos = ({ shown, canMake, onMake, onStop }: Props) => {
  if (!shown || (shown.state === 'offer' && !canMake)) return null
  return (
    <section className="pt-videos" aria-label="Videos">
      <header>
        <b>Videos</b>
        <span className="sf-muted">
          {shown.state === 'offer' && 'Watch the feature with the flag on, then with it off'}
          {shown.state === 'making' && (shown.job ? 'Claude is recording the feature with the flag on, then with it off…' : 'Getting the voice ready. The first time on a machine takes a few minutes…')}
          {shown.state === 'done' && shown.stale && 'Recorded on an older commit'}
        </span>
        <div className="sf-right">
          {shown.state !== 'offer' && shown.job && (
            <LinkBtn look="ghost" href={`?at=activity&run=${encodeURIComponent(`job:${shown.job}`)}`}>
              Open the run
            </LinkBtn>
          )}
          {shown.state === 'making' && !shown.job ? null : shown.state === 'making' ? (
            <Btn look="ghost" onClick={onStop}>
              Stop recording
            </Btn>
          ) : (
            canMake && (
              <Btn look={shown.state === 'done' ? 'ghost' : undefined} title={HINT} onClick={onMake}>
                {shown.state === 'offer' ? 'Record the videos' : shown.state === 'failed' ? 'Try again' : 'Record again'}
              </Btn>
            )
          )}
        </div>
      </header>
      {shown.state === 'failed' && <p className="pt-warn">The videos could not be made: {shown.note}</p>}
      {shown.state === 'done' && (
        <>
          <div className="pt-video-row">
            {shown.videos.map((video) => (
              <figure key={video.file}>
                <video src={`${mediaUrl(shown.job, video.file)}#t=0.5`} controls preload="metadata" playsInline aria-label={VIDEO_LABEL[video.kind]} />
                <figcaption>
                  <b>{VIDEO_LABEL[video.kind]}</b>
                  {video.seconds > 0 && <span className="sf-muted"> · {lengthWords(video.seconds)}</span>}
                  {video.title && <span className="sf-muted"> · {video.title}</span>}
                  {video.problem && <p className="pt-warn">Looks broken: {video.problem}</p>}
                </figcaption>
              </figure>
            ))}
          </div>
          {shown.note && <p className="sf-muted">{shown.note}</p>}
        </>
      )}
    </section>
  )
}
