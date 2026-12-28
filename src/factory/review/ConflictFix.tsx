import type { ConflictFixShown } from '../../hub/previewTest'
import { Btn, LinkBtn } from '../ui/kit'

export const runLink = (run: string) => `?at=activity&run=${encodeURIComponent(run)}`

const FIX_HINT = 'Claude brings the base branch into this PR and resolves the conflicts, without changing what the PR does. The test starts by itself once the preview is built.'

export const ConflictFix = ({ shown, fix, look }: { shown: ConflictFixShown; fix: () => unknown; look?: 'primary' }) => {
  if (shown.show === 'running')
    return (
      <span className="pt-conflict-fix">
        <em>Claude is resolving the conflicts…</em> <LinkBtn look="ghost" href={runLink(shown.run)}>Watch</LinkBtn>
      </span>
    )
  return (
    <span className="pt-conflict-fix">
      {shown.show !== 'offer' && <em className={shown.show === 'failed' ? 'pt-warn' : undefined}>{shown.note}</em>}
      {shown.show !== 'offer' && <LinkBtn look="ghost" href={runLink(shown.run)}>Open the run</LinkBtn>}
      {shown.show !== 'pushed' && (
        <Btn look={look} title={FIX_HINT} onClick={fix}>
          {shown.show === 'failed' ? 'Try again with Claude' : 'Fix conflicts with Claude'}
        </Btn>
      )}
    </span>
  )
}
