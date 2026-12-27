import { useCallback, useEffect, useState } from 'react'
import { FLOWS, type FlowId } from '../../help/howToUse'
import { call } from '../shell/api'
import { Btn, Sheet } from './kit'

type Video = { state: 'getting' } | { state: 'ready'; src: string } | { state: 'failed'; why: string }

const VideoSheet = ({ flow, onClose }: { flow: FlowId; onClose: () => void }) => {
  const [video, setVideo] = useState<Video>({ state: 'getting' })
  const get = useCallback(async () => {
    setVideo({ state: 'getting' })
    try {
      const { src } = await call<{ src: string }>(`/videos?flow=${flow}`)
      setVideo({ state: 'ready', src })
    } catch (error) {
      setVideo({ state: 'failed', why: error instanceof Error ? error.message : String(error) })
    }
  }, [flow])
  useEffect(() => void get(), [get])
  return (
    <Sheet title={FLOWS.find((one) => one.id === flow)?.title ?? 'Video'} onClose={onClose} wide className="sf-video-sheet">
      <div className="sf-video">
        {video.state === 'ready' && <video src={video.src} controls autoPlay playsInline onError={() => setVideo({ state: 'failed', why: 'This browser could not play the video' })} />}
        {video.state === 'getting' && (
          <p className="sf-muted" role="status">
            Getting the video. The first time this takes a moment.
          </p>
        )}
        {video.state === 'failed' && (
          <div role="alert">
            <p>The video does not open: {video.why}.</p>
            <Btn onClick={get}>Try again</Btn>
          </div>
        )}
      </div>
    </Sheet>
  )
}

/** A button that plays the video of one flow, on top of the page. */
export const WatchVideo = ({ flow, children = 'Watch' }: { flow: FlowId; children?: string }) => {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <>
      <Btn look="ghost" onClick={() => setIsOpen(true)} aria-label={children === 'Watch' ? `Watch: ${FLOWS.find((one) => one.id === flow)?.title}` : undefined}>
        {children}
      </Btn>
      {isOpen && <VideoSheet flow={flow} onClose={() => setIsOpen(false)} />}
    </>
  )
}
