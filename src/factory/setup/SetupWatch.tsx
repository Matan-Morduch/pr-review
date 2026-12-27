import { useEffect } from 'react'
import type { SetupView } from '../../../server/setup'
import { openPage } from '../../lib/pageHistory'
import { call } from '../shell/api'
import { placeLink, setupLink } from '../shell/routes'

// Read before the page writes ?at=work into it. A link to a certain page never becomes the setup.
let isBareAddress = window.location.search === ''

export const SetupWatch = () => {
  useEffect(() => {
    if (!isBareAddress) return
    isBareAddress = false
    const isStillWork = () => window.location.search === placeLink('work')
    call<SetupView>('/setup').then(
      ({ opens }) => opens && isStillWork() && openPage(setupLink()),
      () => undefined,
    )
  }, [])
  return null
}
