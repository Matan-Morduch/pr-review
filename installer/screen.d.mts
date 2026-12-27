export const took: (ms: number) => string
export const pressed: (at: number, key: { name?: string; sequence: string }, count: number) => { at: number; chosen: boolean }
