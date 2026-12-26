import type { ClaudeView } from '../../factory/prPlace'
import { Btn, Segmented } from '../../factory/ui/kit'

// The Claude tab is the conversation. What happened before is behind History.
export const ClaudeViews = ({ view, rounds, onView }: { view: ClaudeView; rounds: number; onView: (view: ClaudeView) => void }) => (
  <div className="sf pr-claude-views">
    {view === 'chat' ? (
      <Btn look="ghost" title="The rounds of the review, and how it was prepared" onClick={() => onView('cycles')}>
        History
      </Btn>
    ) : (
      <>
        <Btn look="ghost" onClick={() => onView('chat')}>
          ‹ Conversation
        </Btn>
        <Segmented
          label="History"
          choices={[
            { value: 'cycles', label: `Rounds (${rounds})` },
            { value: 'ordering', label: 'How it was prepared' },
          ]}
          value={view}
          onChange={onView}
        />
      </>
    )}
  </div>
)
