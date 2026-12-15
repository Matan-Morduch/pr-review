export interface VersionFacts {
  mine: string
  served: string | null
  dismissed: string | null
  unknownAction: boolean
}

export const offersReload = ({ mine, served, dismissed, unknownAction }: VersionFacts): boolean => {
  if (served !== null && served === mine) return false
  if (unknownAction) return true
  return served !== null && mine !== '' && served !== dismissed
}
