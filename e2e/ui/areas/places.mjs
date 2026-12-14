// Alignment that every place shares (Activity has its own in activity.mjs): the title, the names of the sections and the lists start on one line.
const page = { edges: { of: '.sf-page > *' } }
export const extra = Object.fromEntries(['inbox', 'work-items', 'work-projects', 'work-pulls', 'work-tickets'].map((name) => [name, page]))
