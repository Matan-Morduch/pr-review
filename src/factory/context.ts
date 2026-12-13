export const CONTEXT_WINDOW = 200_000
export const contextPercent = (tokens: number | null | undefined, window: number = CONTEXT_WINDOW): number | null => (typeof tokens === 'number' && tokens > 0 ? Math.min(100, Math.round((tokens / window) * 100)) : null)
