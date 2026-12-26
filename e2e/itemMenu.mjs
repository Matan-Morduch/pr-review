// The ⋯ menu of an item page. Some of its entries are behind More, which opens in the same menu.
export const openItemMenu = async (page) => {
  await page.getByRole('button', { name: 'More for this item' }).click({ timeout: 20_000 })
  const list = page.locator('.sf-menu-list')
  await list.waitFor()
  return { list, more: list.getByRole('button', { name: 'More', exact: true }) }
}

// Opens the menu, and More when the entry is behind it. False when this item has no such entry.
export const pickInMenu = async (page, name) => {
  const { list, more } = await openItemMenu(page)
  const entry = list.getByRole('button', { name, exact: true })
  if ((await entry.count()) === 0 && (await more.count()) > 0) await more.click()
  if ((await entry.count()) === 0) return false
  await entry.click()
  return true
}

export const mustPick = async (page, name) => {
  if (!(await pickInMenu(page, name))) throw new Error(`The ⋯ menu has no ${name}`)
}
