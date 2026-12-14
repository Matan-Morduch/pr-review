export interface PickChoice {
  value: string
  name: string
  id: string
  detail?: string
}

// Every word has to be in the name or the id. Those where every word starts the id or a word of the name come first; else the order given stays.
export const matchingChoices = <T extends PickChoice>(choices: readonly T[], typed: string): T[] => {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...choices]
  const starts = (choice: T) => {
    const parts = [choice.id, choice.id.replace(/^.*-/, ''), ...choice.name.split(/[^\p{L}\p{N}]+/u)].map((part) => part.toLowerCase())
    return words.every((word) => parts.some((part) => part.startsWith(word)))
  }
  const found = choices.filter((choice) => words.every((word) => `${choice.name} ${choice.id}`.toLowerCase().includes(word)))
  return [...found.filter(starts), ...found.filter((choice) => !starts(choice))]
}
