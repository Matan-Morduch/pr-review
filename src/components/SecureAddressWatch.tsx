import { useEffect } from 'react'
import { fetchSecureAddress, saveLocalState } from '../api'
import { clearNotice, setNotice } from '../lib/notices'
import { keptEntries, moveTarget, offersMove } from '../lib/secureAddress'

const NOTICE = 'secure-address'
const LATER_KEY = 'pr-review.secure-address-later'

export const SecureAddressWatch = () => {
  useEffect(() => {
    fetchSecureAddress().then(
      ({ url }) => {
        if (!offersMove(url, window.location, window.localStorage.getItem(LATER_KEY) !== null)) return
        const show = (detail?: string): void =>
          setNotice({
            id: NOTICE,
            level: 'info',
            title: 'The app has a secure address now',
            text: `${url.replace('https://', '')}: more tabs at once without waiting. Your settings and drafts in this browser move with you.`,
            detail,
            actions: [
              {
                label: 'Move this browser there',
                run: () =>
                  saveLocalState(keptEntries(window.localStorage)).then(
                    () => window.location.assign(moveTarget(url, window.location)),
                    (failure: unknown) => show(`It did not move: ${failure instanceof Error ? failure.message : String(failure)}`),
                  ),
              },
              {
                label: 'Not here',
                run: () => {
                  window.localStorage.setItem(LATER_KEY, new Date().toISOString())
                  clearNotice(NOTICE)
                },
              },
            ],
          })
        show()
      },
      () => undefined,
    )
  }, [])
  return null
}
