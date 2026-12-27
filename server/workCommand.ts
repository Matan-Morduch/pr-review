import { commandResultText } from '../src/hub/orchestrator.ts'
import { type CommandRun, commandRunOf, keptForOwner } from '../src/work/runAsYou.ts'
import type { WorkItem } from '../src/work/work.ts'
import { mayRunCommands } from './autopilot.ts'
import { machineById } from './machines.ts'
import { HttpError } from './store.ts'
import { runAsUser } from './vm.ts'
import { change, loadWork, runStep } from './work.ts'

const COMMAND_TIMEOUT_MS = 10 * 60_000
const STALE_MS = COMMAND_TIMEOUT_MS + 60_000

const withRun = (run: CommandRun) => (item: WorkItem): WorkItem => (item.task ? { ...item, task: { ...item.task, commandRun: run } } : item)

const isLive = (run: CommandRun | null, now: number) => run?.status === 'running' && now - Date.parse(run.at) < STALE_MS

export const runTaskCommand = async (id: string) => {
  const view = await loadWork(id)
  const report = view.task?.report ?? null
  const asked = report?.status === 'waiting' ? report.runAsYou : undefined
  if (!view.task || !asked) throw new HttpError(400, 'Claude asks for no command here')
  const kept = keptForOwner(asked.command)
  if (kept) throw new HttpError(403, kept)
  if (!(await mayRunCommands(view.ticket))) throw new HttpError(409, '"Run a command I approve" is set to Never in Autopilot')
  if (isLive(commandRunOf(view.task), Date.now())) throw new HttpError(409, 'The command is already running')
  const machine = await machineById(view.machine)
  if (!machine) throw new HttpError(409, `The machine ${view.machine} is no longer in Settings → Connections`)
  const started: CommandRun = { cwd: asked.cwd, command: asked.command, status: 'running', exitCode: null, output: '', at: new Date().toISOString() }
  await change(id, withRun(started))
  void finish(id, machine.host, started)
  return loadWork(id)
}

const finish = async (id: string, host: string, started: CommandRun) => {
  try {
    const { exitCode, output } = await runAsUser(host, started.cwd, started.command, COMMAND_TIMEOUT_MS)
    await change(id, withRun({ ...started, status: exitCode === 0 ? 'done' : 'failed', exitCode, output }))
    await runStep(id, { step: 'ask', queue: true, text: `${commandResultText(started.cwd, started.command, exitCode, output)}\n\nGo on with the task from here.` })
  } catch (error) {
    await change(id, withRun({ ...started, status: 'failed', output: error instanceof Error ? error.message : String(error) })).catch(() => undefined)
  }
}
