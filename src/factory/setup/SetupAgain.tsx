import { LinkBtn } from '../ui/kit'
import { setupLink } from '../shell/routes'

export const SetupAgain = () => (
  <p className="sf-muted">
    The first steps, from the check of this computer to the practice review. Nothing you set is lost.{' '}
    <LinkBtn look="ghost" href={setupLink()}>
      Open the setup again
    </LinkBtn>
  </p>
)
