import type { HubPr, PrStatus } from '../hub/hub'
import type { Tone } from './ui/kit'

const TONE: Record<PrStatus, Tone> = { merged: 'done', closed: 'waiting', queued: 'moving', approved: 'moving', changed: 'you', asks: 'you', claude: 'moving', ordering: 'moving', review: 'you', ready: 'you', waiting: 'waiting' }
export const toneOfPr = (pr: Pick<HubPr, 'status' | 'behindParent'>): Tone => (pr.behindParent ? 'stopped' : TONE[pr.status])
