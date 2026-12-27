export interface Places {
  root: string; label: string; unit: string; versions: string; current: string; data: string; backups: string; logs: string
  agent: string; tunnelLabel: string; tunnelAgent: string; unitFile: string
}
export interface AppSettings { node: string; port: number; machineName: string; searchPath: string }
export const placesOf: (name: string | null, home?: string) => Places
export const appPlist: (settings: AppSettings & { places: Places }) => string
export const appUnit: (settings: AppSettings & { places: Places }) => string
export const tunnelArguments: (host: string, port: number) => string[]
export const tunnelPlist: (settings: { places: Places; ssh: string; host: string; port: number; searchPath: string }) => string
export const searchPathOf: (nodeFolder: string, ...lists: string[]) => string
export const versionsToDrop: (ids: string[], keep: string[], count?: number) => string[]
export const lostByRestart: <R extends { survivesRestart: boolean }>(runs: R[]) => R[]
