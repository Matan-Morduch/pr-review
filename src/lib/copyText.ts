// Browsers give a page `navigator.clipboard` only on https and localhost; the app is served over plain http on the home network.
const copyTheOldWay = (text: string): boolean => {
  const before = document.activeElement
  const box = document.createElement('textarea')
  box.value = text
  box.setAttribute('readonly', '')
  box.style.position = 'fixed'
  box.style.opacity = '0'
  document.body.append(box)
  box.select()
  const isCopied = document.execCommand('copy')
  box.remove()
  if (before instanceof HTMLElement) before.focus()
  return isCopied
}

export const copyText = async (text: string): Promise<void> => {
  if (navigator.clipboard) return navigator.clipboard.writeText(text)
  if (!copyTheOldWay(text)) throw new Error('The browser did not let the app copy. Select the text and copy it yourself')
}
