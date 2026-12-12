import { btwQuestion } from '../lib/btw'

export const BtwHint = ({ draft, who = 'Claude' }: { draft: string; who?: string }) => {
  const question = btwQuestion(draft)
  if (question === null) return null
  return (
    <div className="btw-hint" role="status">
      <span className="btw-chip">/btw</span>
      {question ? `A copy of ${who} answers this now, read-only, even while it works. ${who.charAt(0).toUpperCase()}${who.slice(1)} never sees it.` : 'Write your question after /btw.'}
    </div>
  )
}
