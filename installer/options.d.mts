export interface Options {
  command: string; on: string | null; port: number | null; name: string | null
  yes: boolean; noApp: boolean; noOpen: boolean; force: boolean; data: boolean; help: boolean; pulled: boolean
}
export const readOptions: (words: string[]) => Options
export const hostFor: (on: string, platform: string) => string | null
export const again: (name: string | null, words?: string) => string
