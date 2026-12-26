// What a run changes in the made-up world: "opens" a pull request of later.json, "files" a ticket, "writes" a file of the machine.
// In the answer $1 is the first group of "match", $new the id of the filed ticket and $root the sandbox folder.
import { mkdirSync, renameSync, rmdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { readJson, root } from './lib.mjs'

const LOCK = path.join(root, 'world.lock')
const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

// Several runs finish at the same moment, and each must see what the others wrote.
const changeWorld = (apply) => {
  for (let tries = 0; tries < 200; tries += 1) {
    try {
      mkdirSync(LOCK)
      break
    } catch {
      wait(10)
    }
  }
  try {
    const world = readJson('world.json', { tickets: [], prs: [] })
    const answer = apply(world)
    const temp = path.join(root, `world.${process.pid}.tmp`)
    writeFileSync(temp, JSON.stringify(world, null, 1))
    renameSync(temp, path.join(root, 'world.json'))
    return answer
  } finally {
    rmdirSync(LOCK)
  }
}

const open = (number) =>
  changeWorld((world) => {
    const pr = readJson('later.json', {})[number]
    if (!pr || world.prs.some((known) => known.number === pr.number)) return
    const at = new Date().toISOString()
    world.prs.push({ ...pr, createdAt: at, updatedAt: at })
    for (const ticket of world.tickets) if (pr.title.includes(`[${ticket.id}]`)) Object.assign(ticket, { state: 'In Progress', prs: [...(ticket.prs ?? []), `${pr.repo}#${pr.number}`] })
  })

const file = (ticket) =>
  changeWorld((world) => {
    const id = `ANCR-${Math.max(9400, ...world.tickets.map((known) => Number(known.id.split('-')[1]))) + 1}`
    world.tickets.push({ id, createdAt: new Date().toISOString(), ...ticket })
    return id
  })

export const changed = (reply, prompt) => {
  const groups = reply.match ? (new RegExp(reply.match, 's').exec(prompt) ?? []) : []
  const fill = (value, made = '') =>
    JSON.parse(JSON.stringify(value).replaceAll('$new', made).replaceAll('$root', root).replace(/\$([1-9])/g, (whole, at) => (groups[Number(at)] === undefined ? whole : JSON.stringify(groups[Number(at)]).slice(1, -1))))
  if (reply.opens) open(reply.opens)
  if (reply.writes) {
    const { path: at, text } = fill(reply.writes)
    mkdirSync(path.dirname(at), { recursive: true })
    writeFileSync(at, text)
  }
  const made = reply.files ? file(fill(reply.files)) : ''
  return { ...reply, text: fill(reply.text ?? '', made) }
}
