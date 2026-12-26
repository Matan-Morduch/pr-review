/** What a walkthrough page is made from. "code" is the only kind older data knows, so it is what anything unknown means. */
export type WalkthroughKind = 'code' | 'tests'

export const WALKTHROUGH_KINDS: readonly WalkthroughKind[] = ['code', 'tests']
export const walkthroughKind = (value: unknown): WalkthroughKind => (value === 'tests' ? 'tests' : 'code')

export type PluginState = 'ready' | 'off' | 'missing'

/** What the machine's Claude folder says about the plugin. */
export interface PluginAnswer {
  installed: boolean
  enabled: boolean
  /** The name the plugin gives itself: its skills are called by it. */
  namespace: string | null
}

export const pluginState = ({ installed, enabled }: PluginAnswer): PluginState => (!installed ? 'missing' : enabled ? 'ready' : 'off')

export const evidenceSkill = (namespace: string | null): string => `${namespace && /^[\w-]{1,60}$/.test(namespace) ? namespace : 'pr-test-evidence'}:pr-test-evidence`

export const PLUGIN_TEXT: Record<Exclude<PluginState, 'ready'>, { title: (machine: string) => string; body: string; button: string; busy: string }> = {
  missing: { title: (machine) => `From the tests is not installed on ${machine}`, body: 'Claude needs a plugin from our own list for this page. Installing it takes one click.', button: 'Install and make it', busy: 'Installing…' },
  off: { title: (machine) => `From the tests is turned off on ${machine}`, body: 'Claude needs a plugin from our own list for this page. Turning it on takes one click.', button: 'Turn on and make it', busy: 'Turning on…' },
}

/** A link of the page, when it is one the page may open: the PR's own repository on GitHub. */
export const linkToOpen = (value: unknown, repo: string): string | null => {
  if (typeof value !== 'string' || !URL.canParse(value)) return null
  const { origin, pathname, href } = new URL(value)
  return origin === 'https://github.com' && pathname.toLowerCase().startsWith(`/${repo.toLowerCase()}/`) ? href : null
}
