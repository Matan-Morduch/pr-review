import { type HubPr, parallelGroups, type PrStatus, treeRows } from '../hub/hub'
import { prId } from './ids'

export type StackPr = Pick<HubPr, 'repo' | 'number' | 'parent' | 'state' | 'status'>

export interface StackNode {
  id: string
  repo: string
  number: number
  parent: string | null
  children: string[]
  blocks: string[]
  depth: number
}

export interface StackGraph {
  nodes: Map<string, StackNode>
  order: string[]
  blocks: (id: string) => number
  ancestors: (id: string) => string[]
  independent: (id: string) => string[]
  reviewableTogether: string[][]
}

const byRepo = <T extends StackPr>(prs: readonly T[]): T[][] => {
  const repos = new Map<string, Map<number, T>>()
  for (const pr of prs) {
    const key = pr.repo.toLowerCase()
    const known = repos.get(key) ?? new Map<number, T>()
    const before = known.get(pr.number)
    if (!before || (before.parent === null && pr.parent !== null)) known.set(pr.number, pr)
    repos.set(key, known)
  }
  return [...repos.values()].map((known) => [...known.values()])
}

// PR numbers repeat between repos and one PR can be listed under two projects, so everything here is keyed by its id.
export const stackGraph = (prs: readonly StackPr[]): StackGraph => {
  const nodes = new Map<string, StackNode>()
  const order: string[] = []
  const reviewableTogether: string[][] = []
  const open = new Set<string>()
  for (const stack of byRepo(prs)) {
    const numbers = new Set(stack.map((pr) => pr.number))
    const idOf = (number: number) => prId(stack[0].repo, number)
    const add = (pr: StackPr, depth: number) => {
      const id = idOf(pr.number)
      order.push(id)
      if (pr.state === 'open') open.add(id)
      nodes.set(id, { id, repo: pr.repo, number: pr.number, parent: pr.parent !== null && numbers.has(pr.parent) ? idOf(pr.parent) : null, children: [], blocks: [], depth })
    }
    for (const { pr, depth } of treeRows(stack)) add(pr, depth)
    // PRs that point at each other have no root, so the tree walk never reaches them.
    for (const pr of stack) if (!nodes.has(idOf(pr.number))) add(pr, 0)
    for (const group of parallelGroups(stack as { number: number; parent: number | null; status: PrStatus }[])) reviewableTogether.push(group.map((pr) => idOf(pr.number)))
  }
  for (const id of order) {
    const parent = nodes.get(nodes.get(id)?.parent ?? '')
    parent?.children.push(id)
  }
  for (const node of nodes.values()) {
    if (!open.has(node.id)) continue
    const seen = new Set([node.id])
    const waiting = [...node.children]
    for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
      if (seen.has(next) || !open.has(next)) continue
      seen.add(next)
      node.blocks.push(next)
      waiting.push(...(nodes.get(next)?.children ?? []))
    }
  }
  const ancestors = (id: string): string[] => {
    const found: string[] = []
    for (let parent = nodes.get(id)?.parent ?? null; parent !== null && parent !== id && !found.includes(parent); parent = nodes.get(parent)?.parent ?? null) found.push(parent)
    return found
  }
  return {
    nodes,
    order,
    blocks: (id) => nodes.get(id)?.blocks.length ?? 0,
    ancestors,
    independent: (id) => {
      const tied = new Set([id, ...ancestors(id), ...(nodes.get(id)?.blocks ?? [])])
      return nodes.has(id) ? order.filter((other) => open.has(other) && !tied.has(other)) : []
    },
    reviewableTogether,
  }
}
