// The reserved host name of the machine the app itself runs on: commands for it run without ssh.
export const LOCAL_HOST = 'local'

const quoted = (command: string) => `'${command.replace(/'/g, `'\\''`)}'`

/** The command a person types to run something on a machine. */
export const commandOn = (host: string, command: string): string => (host === LOCAL_HOST ? command : `ssh ${host} ${quoted(command)}`)

/** Copies a file kept under the same path from one machine to another, readable only by its owner. Typed on the machine the app runs on. */
export const copyFileCommand = (from: string, to: string, file: string): string => {
  const write = `umask 077; mkdir -p ${file.replace(/\/[^/]*$/, '')} && cat > ${file}`
  return `${commandOn(from, `cat ${file}`)} | ${to === LOCAL_HOST ? `(${write})` : commandOn(to, write)}`
}
