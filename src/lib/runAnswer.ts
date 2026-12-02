const JSON_FENCE = /```json\s[\s\S]*?```/

export const pickAnswer = (turns: readonly string[]): string => {
  const written = turns.filter((turn) => turn.trim())
  const withJson = written.filter((turn) => JSON_FENCE.test(turn))
  return withJson.length > 0 ? withJson[withJson.length - 1] : written.join('\n\n')
}
