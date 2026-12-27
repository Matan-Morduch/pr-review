export interface SettingsPageInfo {
  id: string
  name: string
  parts: readonly string[]
}

// To move a part to another page, move its id. The ids are also addresses (?at=settings&section=<id>), so a link stays right when its part moves.
// The parts themselves are in pages.tsx. A page without parts is not shown.
const PAGES = [
  { id: 'autopilot', name: 'Autopilot', parts: ['general', 'messages', 'own-levels'] },
  { id: 'connections', name: 'Connections', parts: ['integrations', 'slack', 'machines'] },
  { id: 'review', name: 'Review', parts: ['folding'] },
  { id: 'display', name: 'Display and keys', parts: ['device', 'menu-bar', 'keyboard'] },
  { id: 'help', name: 'How to use', parts: ['how-to-use', 'setup'] },
] as const satisfies readonly SettingsPageInfo[]

export type PartId = (typeof PAGES)[number]['parts'][number]

export const SHOWN_PAGES: readonly SettingsPageInfo[] = PAGES.filter((page) => page.parts.length > 0)

// The page a section stands on, and the part to scroll to when it is not at the top of its page.
export const placeOfSection = (section: string, pages: readonly SettingsPageInfo[] = SHOWN_PAGES): { page: SettingsPageInfo; part: string | null } => {
  const named = pages.find((page) => page.id === section)
  if (named) return { page: named, part: null }
  const page = pages.find((one) => one.parts.includes(section)) ?? pages[0]
  return { page, part: page.parts.indexOf(section) > 0 ? section : null }
}
