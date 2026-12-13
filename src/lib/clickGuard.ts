export type ClickFacts = { onButton: boolean; detail: number; allowsRepeat: boolean; busy: boolean }

export const swallowsClick = ({ onButton, detail, allowsRepeat, busy }: ClickFacts) =>
  onButton && (busy || (detail > 1 && !allowsRepeat))

const factsOf = (event: MouseEvent): ClickFacts => {
  const button = event.target instanceof Element ? event.target.closest('button') : null
  return {
    onButton: button !== null,
    detail: event.detail,
    allowsRepeat: button?.hasAttribute('data-repeat') ?? false,
    busy: button?.getAttribute('aria-busy') === 'true',
  }
}

export const installClickGuard = (target: Document) =>
  target.addEventListener(
    'click',
    (event) => {
      if (!swallowsClick(factsOf(event))) return
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    true,
  )
