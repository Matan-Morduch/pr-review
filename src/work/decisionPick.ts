export const pickedOf = (answer: { choice: string | null; own: string | null } | null, writing: boolean): string | null =>
  writing || answer?.own ? 'own' : (answer?.choice ?? null)
