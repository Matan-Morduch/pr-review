// The names of the checks on a plan come from the hooks of the repository. On the screen they say what they are for.
const PURPOSE: Record<string, string> = {
  'implementation-readiness': 'Check before building',
  'tasks-completeness': 'Check that no task is missing',
  'cross-spec': 'Check that it fits the other features',
  'architecture-readiness': 'Check of the technical plan',
}

export const checkPurpose = (name: string): string => {
  const bare = name.trim().replace(/\s+audit$/i, '')
  return PURPOSE[bare.toLowerCase().replace(/\s+/g, '-')] ?? bare
}
