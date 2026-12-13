import type { Notice } from '../../lib/notices'

const OWN = new Set(['secure-address', 'machine:updates', 'hub', 'settings-not-saved'])

// A machine that is down has its own row, but only the notice knows that the login is what is missing.
export const saidHere = (notice: Pick<Notice, 'id' | 'actions'>): boolean => OWN.has(notice.id) || (notice.id.startsWith('machine:') && notice.actions?.some((action) => /command|copied/i.test(action.label)) === true)
