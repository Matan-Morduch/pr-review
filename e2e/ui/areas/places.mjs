// Alignment that every place shares: the title, the names of the sections and the lists start on one line.
const page = { edges: { of: '.sf-page > *' } }
export const extra = Object.fromEntries(['inbox', 'work-items', 'work-projects', 'work-pulls', 'work-tickets', 'activity-now', 'activity-log'].map((name) => [name, page]))
