export interface FutureIdea {
  id: string
  title: string
  text: string
  status: 'next' | 'later' | 'done'
  addedAt: string
}

export const SEED_IDEAS: Omit<FutureIdea, 'addedAt'>[] = [
  { id: 'auto-investigate', title: 'Investigate new alerts by itself', text: 'When a new message lands in #production or #rnd-escalations, start the read-only investigation on anchor-mac without waiting for Investigate. Off by default, with a daily cap.', status: 'next' },
  { id: 'share-bug-flow', title: 'Share Spec Kit’s bug flow with the team', text: 'Today the bug extension is installed only for you, outside the repo. Once it has proven itself, propose adding it to mono for everyone.', status: 'later' },
  { id: 'check-on-design-change', title: 'Check spec and design when the design changes', text: 'Run the spec vs design comparison as soon as the canvas gets a new version, not only every morning.', status: 'later' },
  { id: 'slices-on-anchor-mac', title: 'Run slice agents on anchor-mac too', text: 'Spread herdr agents over dev-vm and anchor-mac when dev-vm is busy.', status: 'later' },
  { id: 'light-theme', title: 'Light theme screens', text: 'A light version of the new screens, matching the design canvas.', status: 'later' },
]

const ID = /^[a-z0-9-]{1,60}$/

export const shapeIdeas = (raw: unknown, at: string): FutureIdea[] => {
  const ideas = (raw as { ideas?: unknown } | null)?.ideas
  if (!Array.isArray(ideas)) return SEED_IDEAS.map((idea) => ({ ...idea, addedAt: at }))
  return ideas
    .filter((idea): idea is FutureIdea => typeof idea === 'object' && idea !== null && typeof idea.id === 'string' && ID.test(idea.id) && typeof idea.title === 'string')
    .map((idea) => ({ id: idea.id, title: idea.title.slice(0, 200), text: typeof idea.text === 'string' ? idea.text.slice(0, 4000) : '', status: idea.status === 'next' || idea.status === 'done' ? idea.status : 'later', addedAt: typeof idea.addedAt === 'string' ? idea.addedAt : at }))
}

export const changeIdeas = (ideas: FutureIdea[], change: Record<string, unknown>, at: string, newId: string): FutureIdea[] => {
  if (typeof change.add === 'string' && change.add.trim()) return [...ideas, { id: newId, title: change.add.trim().slice(0, 200), text: typeof change.text === 'string' ? change.text.slice(0, 4000) : '', status: 'later', addedAt: at }]
  const id = typeof change.id === 'string' ? change.id : ''
  if (!ideas.some((idea) => idea.id === id)) return ideas
  if (change.remove === true) return ideas.filter((idea) => idea.id !== id)
  if (change.move === 'up' || change.move === 'down') {
    const index = ideas.findIndex((idea) => idea.id === id)
    const target = change.move === 'up' ? index - 1 : index + 1
    if (target < 0 || target >= ideas.length) return ideas
    const next = [...ideas]
    ;[next[index], next[target]] = [next[target], next[index]]
    return next
  }
  return ideas.map((idea) =>
    idea.id !== id
      ? idea
      : {
          ...idea,
          title: typeof change.title === 'string' && change.title.trim() ? change.title.trim().slice(0, 200) : idea.title,
          text: typeof change.text === 'string' ? change.text.slice(0, 4000) : idea.text,
          status: change.status === 'next' || change.status === 'later' || change.status === 'done' ? change.status : idea.status,
        },
  )
}
