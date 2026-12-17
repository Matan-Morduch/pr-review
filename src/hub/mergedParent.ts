export interface Compared {
  ahead_by: number
  behind_by?: number
  merge_base_commit?: { sha: string } | null
}

// A squash or rebase merge puts new commits in the base, so a child that shares history with the parent beyond the base still carries the parent's commits, even when it forked from an older head of the parent.
export const carriesMergedParent = async (compare: (range: string) => Promise<Compared>, parent: { headSha: string; baseRef: string }, childSha: string): Promise<boolean> => {
  const shared = (await compare(`${parent.headSha}...${childSha}`)).merge_base_commit?.sha
  if (!shared) return false
  return (await compare(`${encodeURIComponent(parent.baseRef)}...${shared}`)).ahead_by > 0
}
