import { isOwnerKnown, setOwner } from './owner'

const ask = () =>
  fetch('/api/owner')
    .then(async (response) => (response.ok ? setOwner(await response.json()) : undefined))
    .catch(() => undefined)

/** A page writes some messages for Claude itself, so it needs the owner's name too. Before gh is signed in it asks again when you come back to it. */
export const startOwnerOnPage = (): void => {
  void ask()
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !isOwnerKnown()) void ask()
  })
}
