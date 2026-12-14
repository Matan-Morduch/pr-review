const SPACE = /^(padding|margin)(-.+)?$|^(row-|column-)?gap$/
const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i
const SIZE = /(?<![\w.-])-?(?!0(?:px|em|rem)?\b)[\d.]+(?:px|em|rem)\b/

const isOff = (name: string, value: string): boolean => {
  if (name.startsWith('--')) return COLOUR.test(value)
  if (COLOUR.test(value) && name !== 'mask-image') return true
  if (SPACE.test(name) || /^border-(.+-)?radius$/.test(name)) return SIZE.test(value)
  if (name === 'font-size') return !/^(inherit|0|var\(--text-[a-z]+\))$/.test(value)
  if (name === 'font') return value !== 'inherit' && (SIZE.test(value) || /%|\/[\d.]/.test(value) || /^(500|700|bold)\b/.test(value))
  if (name === 'font-weight') return !/^(400|600|inherit)$/.test(value)
  if (name === 'line-height') return !/^(0|1|inherit|var\(--lh[a-z-]*\))$/.test(value)
  return name === 'text-transform' && value === 'uppercase'
}

// Every declaration that has a raw value where a variable of tokens.css belongs.
export const offScale = (text: string, isCss: boolean): string[] => {
  if (isCss) {
    const bare = text.replace(/\/\*[\s\S]*?\*\//g, '')
    return [...bare.matchAll(/(?<![\w-])([\w-]+)\s*:\s*([^;{}]+)(?=[;}])/g)].flatMap(([, name = '', value = '']) => (isOff(name, value.trim()) ? [`${name}: ${value.trim()}`] : []))
  }
  return [...text.matchAll(/style=\{\{([\s\S]*?)\}\}/g)].flatMap(([, body = '']) =>
    [...body.matchAll(/\b(padding\w*|margin\w*|gap|rowGap|columnGap|fontSize|fontWeight|borderRadius|color|background\w*)\s*:\s*([^,}]+)/g)].flatMap(([, name, value = '']) =>
      /^['"`]?(0|var\(--[\w-]+\)|inherit|auto)['"`]?$/.test(value.trim()) ? [] : [`${name}: ${value.trim()}`],
    ),
  )
}
