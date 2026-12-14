interface Wish {
  ref: string
  go: () => unknown
  isChosen: boolean
}

// What you pressed while the PR had no Claude session. It goes on once, when you choose a session here for it.
// A session that comes from another action, another tab or another device starts nothing in this one.
export const createSessionWish = () => {
  let wish: Wish | null = null
  return {
    keep: (ref: string, go: () => unknown) => void (wish = { ref, go, isChosen: false }),
    forget: () => void (wish = null),
    choose: () => {
      if (wish) wish = { ...wish, isChosen: true }
    },
    // Asked when the PR has a session: the wish is used up, whether it goes on or not.
    take: (ref: string | null): (() => unknown) | null => {
      const asked = wish
      wish = null
      return asked?.isChosen && asked.ref === ref ? asked.go : null
    },
  }
}
