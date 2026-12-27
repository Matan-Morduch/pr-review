// What the installer prints and asks.
import { createInterface, emitKeypressEvents } from 'node:readline'
import { Problem } from './options.mjs'

const colours = process.stdout.isTTY && !process.env.NO_COLOR
const paint = (code) => (text) => (colours ? `\x1b[${code}m${text}\x1b[0m` : text)
export const bold = paint('1')
export const blue = paint('94')
export const green = paint('92')
export const yellow = paint('93')
export const red = paint('91')
export const grey = paint('90')

export const took = (ms) => {
  const seconds = Math.max(1, Math.round(ms / 1000))
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

export const say = (text = '') => console.log(text)
export const done = (text, detail = '') => say(`${green('✓')} ${text}${detail ? ` ${grey(detail)}` : ''}`)
export const warn = (text) => say(`${yellow('!')} ${text}`)

let waiting = null
/** Says what goes on now. The line is replaced by the next `done`. */
export const busy = (text) => {
  quiet()
  if (!process.stdout.isTTY) return
  const since = Date.now()
  const draw = () => process.stdout.write(`\r\x1b[2K${grey(`· ${text}… ${took(Date.now() - since)}`)}`)
  draw()
  waiting = setInterval(draw, 1000)
}
export const quiet = () => {
  if (waiting === null) return
  clearInterval(waiting)
  waiting = null
  process.stdout.write('\r\x1b[2K')
}

/** What one key does to a list with `count` choices: the new place, and whether that is the answer. */
export const pressed = (at, key, count) => {
  if (key.name === 'up' || key.name === 'k') return { at: (at + count - 1) % count, chosen: false }
  if (key.name === 'down' || key.name === 'j') return { at: (at + 1) % count, chosen: false }
  if (key.name === 'return' || key.name === 'enter') return { at, chosen: true }
  const number = Number(key.sequence)
  return Number.isInteger(number) && number >= 1 && number <= count && /^\d$/.test(key.sequence) ? { at: number - 1, chosen: true } : { at, chosen: false }
}

const choiceLines = (choices, at) =>
  choices.flatMap(({ name, text, more }, place) => [
    '',
    place === at ? blue(bold(`  ❯ ${place + 1}. ${name}`)) : bold(`    ${place + 1}. ${name}`),
    `       ${text}`,
    grey(`       ${more}`),
  ])

const canAsk = () => Boolean(process.stdin.isTTY && process.stdout.isTTY)

/** `onStop` is what Ctrl+C does: while keys are read one by one, the terminal does not send it as a signal. */
export const choose = (question, choices, foot, onStop) => {
  if (!canAsk()) throw new Problem('There is no terminal to ask in. Say where it should run: --on mac, or --on <ssh name>')
  say(`${yellow('?')} ${bold(question)}`)
  return new Promise((resolve) => {
    let at = 0
    let drawn = 0
    const draw = () => {
      const lines = [...choiceLines(choices, at), '', grey(foot)]
      if (drawn > 0) process.stdout.write(`\x1b[${drawn}A`)
      process.stdout.write(lines.map((line) => `\x1b[2K${line}\n`).join(''))
      drawn = lines.length
    }
    const end = () => {
      process.stdin.off('keypress', onKey)
      process.stdin.setRawMode(false)
      process.stdin.pause()
      process.stdout.write(`\x1b[${drawn + 1}A\x1b[J`)
    }
    const onKey = (_text, key) => {
      if (key.ctrl && key.name === 'c') {
        end()
        onStop()
        return
      }
      const next = pressed(at, key, choices.length)
      at = next.at
      if (!next.chosen) return draw()
      end()
      say(`${green('✓')} ${bold(question)} ${blue(choices[at].name)}`)
      resolve(at)
    }
    emitKeypressEvents(process.stdin)
    process.stdin.setRawMode(true)
    process.stdin.resume()
    process.stdin.on('keypress', onKey)
    draw()
  })
}

/** One line of text. Without a terminal it reads the next line of what was piped in. */
export const ask = (question, onStop) =>
  new Promise((resolve) => {
    const lines = createInterface({ input: process.stdin, output: process.stdout })
    let answered = false
    lines.on('SIGINT', () => {
      answered = true
      lines.close()
      onStop()
    })
    lines.on('close', () => answered || resolve(''))
    lines.question(`${yellow('?')} ${bold(question)} `, (answer) => {
      answered = true
      lines.close()
      resolve(answer.trim())
    })
  })

export const askYes = async (question, onStop) => /^y(es)?$/i.test(await ask(`${question} [y/N]`, onStop))
