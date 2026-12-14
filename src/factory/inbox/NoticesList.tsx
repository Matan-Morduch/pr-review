import { type Notice, useNotices } from '../../lib/notices'
import { Btn, Strip } from '../ui/kit'
import { saidHere } from './notices'

// The app's own troubles. What is about your work is a row of the Inbox, so it is not said twice.
export const Notices = () => {
  const notices = useNotices().filter(saidHere)
  return notices.map((notice: Notice) => (
    <Strip
      key={notice.id}
      title={`${notice.level === 'info' ? '' : '■ '}${notice.title}.`}
      action={notice.actions?.map((action) => (
        <Btn key={action.label} look="ghost" disabled={action.disabled} onClick={action.run}>
          {action.label}
        </Btn>
      ))}
    >
      {[notice.text, notice.detail].filter(Boolean).join(' ')}
    </Strip>
  ))
}
