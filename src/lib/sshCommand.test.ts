import { describe, expect, it } from 'vitest'
import { commandOn, copyFileCommand } from './sshCommand'

describe('a command shown to a person', () => {
  it('goes through ssh for another machine and stands alone for this one', () => {
    expect(commandOn('me@box', "echo 'a'")).toBe(`ssh me@box 'echo '\\''a'\\'''`)
    expect(commandOn('local', 'gh auth login')).toBe('gh auth login')
  })

  it('copies a file between machines, from and to this one too', () => {
    const file = '~/.pr-review/token'
    expect(copyFileCommand('a', 'b', file)).toBe("ssh a 'cat ~/.pr-review/token' | ssh b 'umask 077; mkdir -p ~/.pr-review && cat > ~/.pr-review/token'")
    expect(copyFileCommand('local', 'b', file)).toBe("cat ~/.pr-review/token | ssh b 'umask 077; mkdir -p ~/.pr-review && cat > ~/.pr-review/token'")
    expect(copyFileCommand('a', 'local', file)).toBe("ssh a 'cat ~/.pr-review/token' | (umask 077; mkdir -p ~/.pr-review && cat > ~/.pr-review/token)")
  })
})
