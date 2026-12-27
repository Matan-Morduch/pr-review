import { LOCAL_HOST } from '../lib/sshCommand.ts'

interface KnownMachine {
  id: string
  name: string
  host: string
}

const hostName = (host: string) => host.split('@').pop() ?? host

export const machineOfHost = (host: string | null, machines: readonly KnownMachine[], here: string): string | null => {
  const wanted = host === null ? here : hostName(host)
  return machines.find((machine) => hostName(machine.host) === wanted || (host === null && (machine.name === here || machine.host === LOCAL_HOST)))?.id ?? null
}
