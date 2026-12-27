import type { MachineLoad } from '../../hub/machinePick'
import { putBugSkills, useMachines } from '../../lib/machines'
import { Btn, Problem } from '../ui/kit'
import './bugSkills.css'

// Only on a machine that answers and lacks them. Work goes on without them, so this never makes a machine "not ready".
export const BugSkills = ({ machine, load }: { machine: string; load?: MachineLoad }) => {
  const problem = useMachines().skillProblems[machine]
  if (!load?.reachable || !load.missingSkills?.length) return null
  return (
    <div className="bug-skills">
      <span>Spec Kit’s skills for fixing bugs are not on it. Claude takes the same steps without them.</span>
      <Btn busyText="Adding…" onClick={() => putBugSkills(machine)}>
        Add them
      </Btn>
      <Problem>{problem}</Problem>
    </div>
  )
}
