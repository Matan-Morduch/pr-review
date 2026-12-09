const JSON_FENCE = /```json\s[\s\S]*?```/

export const pickAnswer = (turns: readonly string[]): string => {
  const written = turns.filter((turn) => turn.trim())
  const withJson = written.filter((turn) => JSON_FENCE.test(turn))
  return withJson.length > 0 ? withJson[withJson.length - 1] : written.join('\n\n')
}

export const QUIET_AFTER_ANSWER_MS = 180_000
export const QUIET_WITH_BACKGROUND_MS = 70 * 60_000

export const startsBackgroundWork = (tool: string, input: Record<string, unknown>): boolean => tool === 'Monitor' || input.run_in_background === true

export const quietAfterAnswerMs = (usedBackground: boolean): number => (usedBackground ? QUIET_WITH_BACKGROUND_MS : QUIET_AFTER_ANSWER_MS)
