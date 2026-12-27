import { describe, expect, it } from 'vitest'
import { rebootNotice, sshFailureState, stuckRebootText } from './machineHealth'

describe('why an ssh check failed', () => {
  it('tells a stuck reboot apart from an expired login and a plain outage', () => {
    expect(sshFailureState('System is going down. Unprivileged users are not permitted to log in anymore.')).toBe('rebooting')
    expect(sshFailureState('fatal: Access denied for user matan by PAM account configuration [preauth]')).toBe('rebooting')
    expect(sshFailureState('dev-vm: gcloud login expired. Run: ~/.local/bin/vm-login')).toBe('login')
    expect(sshFailureState('Connection timed out during banner exchange')).toBe('unreachable')
  })

  it('says since when a reboot is stuck and what to do', () => {
    expect(stuckRebootText('homebox', new Date('2026-12-10T04:31:00Z'))).toBe('homebox started a reboot and has not finished it since 04:31 UTC, so it refuses every login. Turn it off and on again.')
  })
})

describe('a pending reboot for updates', () => {
  it('names the packages, up to three', () => {
    expect(rebootNotice('homebox', true, true, ['linux-image-6.8.0-90-generic', 'libc6', 'openssh-server', 'systemd'])).toBe('homebox needs a reboot to finish installing updates (linux-image-6.8.0-90-generic, libc6, openssh-server and 1 more). The nightly reboot at 04:30 UTC does it, or reboot it yourself.')
    expect(rebootNotice('homebox', true, true, [])).toBe('homebox needs a reboot to finish installing updates. The nightly reboot at 04:30 UTC does it, or reboot it yourself.')
    expect(rebootNotice('dev-vm', false, true, [])).toBe('dev-vm needs a reboot to finish installing updates. Reboot it when nothing runs there.')
    expect(rebootNotice('homebox', true, false, ['libc6'])).toBeNull()
  })
})
