// One line of a list shows no Markdown: the marks go, the words stay. Single stars and underscores stay, they are often part of a name.
export const plainLine = (text: string): string =>
  text
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/!?\[([^\]\n]*)\]\([^)\s]*\)/g, '$1')
    .replace(/(\*\*|__)(?=\S)(.*?\S)\1/gs, '$2')
    .replace(/`+([^`\n]+)`+/g, '$1')
