// Measures a page that is open in the browser: edges, gaps, sizes, touch areas, contrast. It looks only at what is on the page, so it works with any data.
const HELPERS = () => {
  // With a sheet open, only the sheet counts: nothing under it can be reached.
  const sheets = document.querySelectorAll('.sf-overlay, .dialog-backdrop')
  const on = sheets[sheets.length - 1]
  const seen = (element) => (!on || on.contains(element)) && element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && element.getBoundingClientRect().width > 0
  const name = (element) => `${element.tagName.toLowerCase()}${[...element.classList].slice(0, 3).map((one) => `.${one}`).join('')} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
  const colour = (value) => {
    const canvas = (window.__canvas ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }))
    canvas.clearRect(0, 0, 1, 1)
    canvas.fillStyle = value
    canvas.fillRect(0, 0, 1, 1)
    const [red, green, blue, alpha] = canvas.getImageData(0, 0, 1, 1).data
    return [red, green, blue, alpha / 255]
  }
  const over = ([red, green, blue, alpha], below) => [red, green, blue].map((part, index) => part * alpha + below[index] * (1 - alpha))
  const behind = (element) => {
    const layers = []
    for (let at = element; at; at = at.parentElement) {
      const layer = colour(getComputedStyle(at).backgroundColor)
      if (layer[3] > 0) layers.push(layer)
      if (layer[3] === 1) break
    }
    return layers.reverse().reduce((below, layer) => over(layer, below), [28, 28, 30])
  }
  const light = (rgb) => {
    const [red, green, blue] = rgb.map((part) => (part / 255 <= 0.03928 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue
  }
  const contrast = (element) => {
    const below = behind(element)
    const [high, low] = [light(over(colour(getComputedStyle(element).color), below)), light(below)].sort((left, right) => right - left)
    return (high + 0.05) / (low + 0.05)
  }
  window.__ui = { seen, name, contrast }
}

export const SCALE = { sizes: [11, 12, 13, 15, 17, 22, 28], weights: [400, 600], spaces: [0, 4, 8, 12, 16, 24, 32, 48] }

// Each check gives a list of what is wrong, as text. Empty means good.
export const CHECKS = {
  // Nothing sticks out of the window, and no text is cut without an ellipsis.
  overflow: (page) =>
    page.evaluate(() => {
      const { seen, name } = window.__ui
      const wide = document.documentElement.scrollWidth - window.innerWidth
      const out = wide > 0 ? [`the page is ${wide}px too wide`] : []
      const scrolls = (element) => { for (let at = element; at && at !== document.body; at = at.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(at).overflowX)) return true; return false }
      // The words themselves: a touch area that reaches past the button is not text.
      const wordsOf = (element) => { const range = document.createRange(); range.selectNodeContents(element); return range.getBoundingClientRect().width }
      for (const element of document.querySelectorAll('body *')) {
        if (!seen(element)) continue
        const box = element.getBoundingClientRect()
        if (box.right > window.innerWidth + 1 && !scrolls(element.parentElement)) out.push(`${name(element)} ends at ${Math.round(box.right)}`)
        const style = getComputedStyle(element)
        const direct = [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())
        if (direct && element.matches('button, a') && style.display !== 'inline' && style.overflowX === 'visible' && element.clientWidth > 1 && wordsOf(element) > element.clientWidth + 1) out.push(`the text of ${name(element)} is wider than it is`)
        if (direct && element.clientHeight > 1 && element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 1 && /hidden|clip/.test(style.overflowX) && style.textOverflow !== 'ellipsis' && style.webkitLineClamp === 'none') out.push(`${name(element)} is cut`)
      }
      return out
    }),
  // Text sizes and weights of the scale only (the size settings are at 100 %).
  type: (page, { skip = 'pre, code, .markdown-body, .code' } = {}) =>
    page.evaluate(({ sizes, weights, skip }) => {
      const { seen, name } = window.__ui
      const out = []
      for (const element of document.querySelectorAll('body *')) {
        if (element.closest(`${skip}, svg, option, script, style`) || !seen(element) || ![...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())) continue
        const style = getComputedStyle(element)
        if (!sizes.includes(Number.parseFloat(style.fontSize))) out.push(`${name(element)} is ${style.fontSize}`)
        if (!weights.includes(Number(style.fontWeight))) out.push(`${name(element)} has weight ${style.fontWeight}`)
      }
      return out
    }, { ...SCALE, skip }),
  // These all start (or end) on the same line.
  edges: (page, { of, side = 'left', off = 0.6, optional = false }) =>
    page.evaluate(({ of, side, off, optional }) => {
      const { seen, name } = window.__ui
      const boxes = [...document.querySelectorAll(of)].filter(seen).map((element) => ({ element, at: element.getBoundingClientRect()[side] }))
      if (boxes.length === 0) return optional ? [] : [`nothing matches ${of}`]
      const counts = new Map()
      for (const { at } of boxes) counts.set(Math.round(at), (counts.get(Math.round(at)) ?? 0) + 1)
      const common = [...counts].sort((left, right) => right[1] - left[1])[0][0]
      const line = boxes.find(({ at }) => Math.round(at) === common).at
      return boxes.filter(({ at }) => Math.abs(at - line) > off).map(({ element, at }) => `${name(element)} ${side} ${at.toFixed(1)}, the others ${line.toFixed(1)}`)
    }, { of, side, off, optional }),
  // The text of these sits on one baseline: a mark of no size put after the first text of each shows where it is.
  baselines: (page, { of, off = 0.6 }) =>
    page.evaluate(({ of, off }) => {
      const { seen, name } = window.__ui
      const found = [...document.querySelectorAll(of)].filter(seen).map((element) => {
        // The text goes into a span with the mark, so in a flex box both stay on the line of the text.
        const text = [...element.childNodes].find((node) => node.nodeType === 3 && node.textContent.trim())
        if (!text) return { element, at: Number.NaN }
        const holder = document.createElement('span')
        const probe = Object.assign(document.createElement('span'), { style: 'display:inline-block;width:0;height:0;vertical-align:baseline' })
        text.replaceWith(holder)
        holder.append(text, probe)
        const at = probe.getBoundingClientRect().top
        holder.replaceWith(text)
        return { element, at }
      })
      if (found.length === 0) return [`nothing matches ${of}`]
      return found.slice(1).filter(({ at }) => Math.abs(at - found[0].at) > off).map(({ element, at }) => `${name(element)} baseline ${at.toFixed(1)}, ${name(found[0].element)} ${found[0].at.toFixed(1)}`)
    }, { of, off }),
  // The room between the visible children of `inside` is always the same, or one of `allowed`.
  gaps: (page, { inside, allowed }) =>
    page.evaluate(({ inside, allowed }) => {
      const { seen, name } = window.__ui
      return [...document.querySelectorAll(inside)].filter(seen).flatMap((box) => {
        const parts = [...box.children].filter((part) => seen(part) && !/absolute|fixed/.test(getComputedStyle(part).position)).map((element) => ({ element, box: element.getBoundingClientRect() }))
        const gaps = parts.slice(1).flatMap((part, index) => {
          const before = parts[index].box
          const down = part.box.top - before.bottom
          const across = part.box.left - before.right
          return down >= -0.6 ? [{ part, gap: down }] : across >= -0.6 ? [{ part, gap: across }] : []
        })
        const good = allowed ?? [gaps[0]?.gap ?? 0]
        return gaps.filter(({ gap }) => !good.some((one) => Math.abs(one - gap) <= 0.6)).map(({ part, gap }) => `${gap.toFixed(1)}px before ${name(part.element)}, should be ${good.map((one) => Math.round(one * 10) / 10).join(' or ')}`)
      })
    }, { inside, allowed }),
  // Inside one list: the marks, the titles and the last buttons line up (a button without a background by its text), and rows with the same number of lines are equally high.
  rows: (page, { list = '.sf-group', row = '.sf-row', title = '.sf-row-title', mark = '.sf-mark', indent = true } = {}) =>
    page.evaluate(({ list, row, title, mark, indent }) => {
      const { seen, name } = window.__ui
      const out = []
      for (const group of [...document.querySelectorAll(list)].filter(seen)) {
        const rows = [...group.querySelectorAll(row)].filter((one) => seen(one) && one.closest(list) === group)
        const flat = rows.filter((one) => !indent || !getComputedStyle(one).getPropertyValue('--depth').trim())
        for (const [what, side, selector] of [['mark', 'left', `:scope > ${mark}`], ['title', 'left', title], ['actions', 'right', ':scope > .sf-row-actions > :last-child']]) {
          const found = flat.flatMap((one) => { const part = one.querySelector(selector); const inset = part?.matches('.sf-btn.ghost') && side === 'right' ? Number.parseFloat(getComputedStyle(part).paddingRight) : 0; return part && seen(part) && (side === 'left' || Math.abs(part.getBoundingClientRect().top - one.getBoundingClientRect().top) < one.offsetHeight / 2 || window.innerWidth > 760) ? [{ part, at: part.getBoundingClientRect()[side] - inset }] : [] })
          const first = found[0]
          for (const { part, at } of found.slice(1)) if (Math.abs(at - first.at) > 0.6) out.push(`${what} ${name(part)} ${side} ${at.toFixed(1)}, the first row ${first.at.toFixed(1)}`)
        }
        const heights = new Map()
        for (const one of rows) {
          const middle = one.querySelector(title)?.closest(`${row} > *`)
          if (!middle) continue
          // Where the row itself lays out the actions (display: contents), the last one stands for them.
          const box = one.querySelector(':scope > .sf-row-actions')
          const actions = (box && getComputedStyle(box).display === 'contents' ? [...box.children].findLast(seen) : box)?.getBoundingClientRect()
          // Buttons on a line of their own make a row of another shape than buttons beside the text.
          const key = `${Math.round(middle.getBoundingClientRect().height)}/${Math.round(actions?.height ?? 0)}/${actions && actions.top >= middle.getBoundingClientRect().bottom - 0.6 ? 'below' : 'beside'}`
          const edge = one === group.firstElementChild ? 0 : Number.parseFloat(getComputedStyle(one).borderTopWidth)
          const height = one.getBoundingClientRect().height - edge
          if (heights.has(key) && Math.abs(heights.get(key) - height) > 1.1) out.push(`${name(one)} is ${height.toFixed(1)} high, one like it ${heights.get(key).toFixed(1)}`)
          else if (!heights.has(key)) heights.set(key, height)
        }
      }
      return out
    }, { list, row, title, mark, indent }),
  // At least 44 x 44 px answers to a finger. Links inside a sentence are excepted.
  touch: (page, { skip = '.code, .diff-row', within = 'body', min = 44 } = {}) =>
    page.evaluate(({ skip, within, min }) => {
      const { seen, name } = window.__ui
      const out = []
      for (const element of document.querySelectorAll('button, a[href], select, summary, input, textarea, [role="button"], [role="switch"]')) {
        if (!seen(element) || element.disabled || element.closest(skip) || !element.closest(within)) continue
        element.scrollIntoView({ block: 'center', inline: 'center' })
        const box = element.getBoundingClientRect()
        if (getComputedStyle(element).display === 'inline' && (element.parentElement.textContent ?? '').trim().length > (element.textContent ?? '').trim().length) continue
        const label = element.closest('label') ?? element.labels?.[0]
        const same = (x, y) => { const hit = document.elementFromPoint(x, y); return hit && (hit === element || element.contains(hit) || (label && label.contains(hit)) || hit.closest('a, button') === element) }
        const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
        if (!same(x, y)) continue
        const reach = (dx, dy) => { let at = 0; while (at < min && same(x + dx * (at + 1), y + dy * (at + 1))) at += 1; return at }
        const [high, wide] = [reach(0, -1) + reach(0, 1) + 1, reach(-1, 0) + reach(1, 0) + 1]
        if (high < min - 1 || wide < min - 1) out.push(`${name(element)} answers on ${wide}x${high}`)
      }
      return out
    }, { skip, within, min }),
  contrast: (page, { skip = '.code, pre' } = {}) =>
    page.evaluate((skip) => {
      const { seen, name, contrast } = window.__ui
      const out = []
      for (const element of document.querySelectorAll('body *')) {
        if (element.closest(`${skip}, svg, option, script, style, :disabled, [aria-disabled="true"]`) || !seen(element) || ![...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())) continue
        const style = getComputedStyle(element)
        const size = Number.parseFloat(style.fontSize)
        const glyph = element.getAttribute('role') === 'img' || /^[^\p{L}\p{N}]+$/u.test(element.textContent.trim())
        const needed = glyph || size >= 24 || (size >= 18.6 && Number(style.fontWeight) >= 600) ? 3 : 4.5
        const found = contrast(element)
        if (found < needed - 0.05) out.push(`${name(element)} has ${found.toFixed(2)}, needs ${needed}`)
      }
      return out
    }, skip),
  // Buttons next to each other are equally high, and one screen has one blue button.
  buttons: (page, { max = 1, primary = '.sf-btn.primary, .btn-primary' } = {}) =>
    page.evaluate(({ max, primary }) => {
      const { seen, name } = window.__ui
      const out = []
      const blue = [...document.querySelectorAll(primary)].filter((one) => seen(one) && one.getBoundingClientRect().top < window.innerHeight)
      if (blue.length > max) out.push(`${blue.length} blue buttons: ${blue.map(name).join(', ')}`)
      for (const box of new Set([...document.querySelectorAll('.sf-btn, .btn')].filter(seen).map((one) => one.parentElement))) {
        const inside = [...box.children].filter((one) => one.matches('.sf-btn, .btn') && seen(one)).map((one) => ({ one, box: one.getBoundingClientRect() }))
        for (const { one, box: at } of inside.slice(1)) if (Math.abs(at.top - inside[0].box.top) < 8 && Math.abs(at.height - inside[0].box.height) > 0.6) out.push(`${name(one)} is ${at.height} high, its neighbour ${inside[0].box.height}`)
      }
      return out
    }, { max, primary }),
  // Tab shows where you are.
  focus: async (page, { times = 25 } = {}) => {
    const out = []
    for (let step = 0; step < times; step += 1) {
      await page.keyboard.press('Tab')
      const bad = await page.evaluate(() => {
        const at = document.activeElement
        if (!at || at === document.body) return null
        const style = getComputedStyle(at)
        return (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 1) || style.boxShadow !== 'none' || at.closest('.sf-palette') ? null : window.__ui.name(at)
      })
      if (bad) out.push(`no focus ring on ${bad}`)
    }
    return out
  },
}

const ALWAYS = ['overflow', 'type', 'rows', 'contrast', 'buttons']
let failures = 0
// page: an open page; extra: { check name: options, or a list of options, or false to leave it out }
export const measure = async (page, where, extra = {}) => {
  await page.evaluate(HELPERS)
  const phone = page.viewportSize().width < 761
  const wanted = { ...Object.fromEntries(ALWAYS.map((name) => [name, {}])), ...(phone ? { touch: {} } : {}), ...extra }
  for (const [name, options] of Object.entries(wanted)) {
    if (options === false || (name === 'touch' && !phone)) continue
    for (const one of [options].flat()) {
      const wrong = [...new Set(await CHECKS[name](page, one))]
      if (wrong.length > 0) failures += 1
      console.log(`${wrong.length === 0 ? 'ok  ' : 'FAIL'} ${where}: ${name}${one.of || one.inside ? ` ${one.of ?? one.inside}` : ''}${wrong.slice(0, 12).map((text) => `\n       ${text}`).join('')}${wrong.length > 12 ? `\n       and ${wrong.length - 12} more` : ''}`)
    }
  }
}
export const failed = () => failures
