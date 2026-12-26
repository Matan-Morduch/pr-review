import { answers, btn, edit, json, quiet, side, tick, under } from './bug.mjs'
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString()
const link = (channel, n) => `https://sandbox.slack.com/archives/${channel}/p1700000000000${n}`
const PDF = { channel: '#production', link: link('C2', 300), at: ago(120), title: 'Agreement PDF render failed', source: 'sentry', handled: false }
const EMAIL = { channel: '#alerts', link: link('C3', 310), at: ago(50), title: 'Email queue is slow', source: 'other', handled: false }
const PAY = { channel: '#escalations', link: link('C4', 320), at: ago(180), title: 'A client cannot pay an invoice by card', source: 'person', handled: false }
const found = { summary: 'Clients with a saved card from before June get an error when they pay.', why: 'The payment form sends the old card id, and the payment service does not know it any more.', confidence: 'sure', timeline: [], cause: 'The payment form sends the old card id.', checked: '', next: 'fix', area: 'backend', reply: 'Found it: old card ids are refused. A fix is on the way.', slug: 'old-card-id', actions: [], evidence: [{ fact: '14 payments failed with "unknown card" since Tuesday', source: 'logs' }], notChecked: '' }
const SETTINGS = { x: 264, y: 104, width: 1000, height: 512 }, ROWS = { x: 288, y: 100, width: 968, height: 300 }
const row = (page, text) => page.locator('[data-row]', { hasText: text })
const add = async ({ page, click, type, wait }, list, name) => { const group = page.getByRole('group', { name: list, exact: true }); await click(group.locator('input')); await type(name); await page.keyboard.press('Escape'); await click(group.getByRole('button', { name: 'Add', exact: true })); await group.getByText(name).waitFor(); await wait(200) }
export default { start: '/?at=settings&section=connections', prepare: (dir) => {
  quiet(dir)
  edit(dir, 'data/jobs.json', (v) => { v.jobs = v.jobs.filter((job) => job.kind !== 'devtest') })
  edit(dir, 'data/slack-channels.json', (v) => { v.channels = ['#returns', '#production', '#alerts', '#escalations'] })
  edit(dir, 'data/alert-channels.json', () => ({ alerts: ['#production'], escalations: [], ids: {}, left: [] }))
  edit(dir, 'data/work-alerts.json', () => ({ alerts: [EMAIL, PDF, PAY], loadedAt: ago(120), error: null, removed: [] }))
  answers(dir, [
    { match: 'Step: investigate and assess', stepMs: 700, delayMs: 900, tools: [{ name: 'Bash', input: { command: 'gcloud logging read "unknown card" --freshness=7d' } }, { name: 'Read', input: { file_path: 'services/payments/card.go' } }], text: json('Backend, sure. I suggest a fix.', { alert: found }) },
    { match: 'Read the messages of the last', delayMs: 300, text: json('Read.', { alerts: [{ ...EMAIL, mark: 'done' }, { ...PDF, mark: 'none' }, { ...PAY, mark: 'none' }], checked: [] }) },
  ])
}, steps: [
  { do: async ({ page, to, zoom, wait }) => { zoom(1.25, SETTINGS); await to(under(page.getByText(/Claude reads these channels every hour/))); await wait(1500) } },
  { do: async (at) => { await at.to(under(at.page.getByRole('button', { name: 'Connections', exact: true }).or(at.page.getByRole('link', { name: 'Connections', exact: true })).first())); await at.wait(1300); await add(at, 'alerts', '#alerts'); await add(at, 'escalations', '#escalations'); await at.wait(500) } },
  { do: async ({ page, to, wait, zoom, place, click }) => { zoom(); await click(side(page, 'Work')); const other = page.getByText(/^Other · /).first(); await other.waitFor(); await place(other, 140); zoom(1.3, ROWS); await to(under(row(page, 'Email queue').first())); await wait(900); await to(under(row(page, PAY.title).first())); await wait(1300); await click(row(page, PAY.title).getByRole('link', { name: 'Open' })) } },
  { do: async ({ page, click, to, wait, zoom }) => { const next = page.locator('.sf-next'); await next.waitFor(); zoom(1.3, { x: 288, y: 60, width: 968, height: 400 }); await wait(500); await click(next.getByRole('button', { name: 'Look into it' })); await next.getByText(/without changing anything/).waitFor(); zoom(1.65, { x: 212, y: 60, width: 640, height: 390 }); await to(under(next)); await wait(1000) } },
  { do: async ({ page, to, wait, zoom }) => { await btn(page, 'Fix it here').waitFor(); zoom(1.65, { x: 212, y: 90, width: 640, height: 390 }); await wait(900); for (const name of ['Fix it here', 'Hand over', 'Not a bug']) { await to(under(btn(page, name))); await wait(600) } } },
  { do: async ({ page, base, to, wait, zoom, place, click }) => { zoom(); await click(side(page, 'Work')); const other = page.getByText(/^Other · /).first(); await other.waitFor(); await place(other, 140); zoom(1.3, ROWS); await to(under(row(page, EMAIL.title).first())); await wait(900); await tick(base, 'alerts'); await row(page, EMAIL.title).waitFor({ state: 'hidden' }); await wait(1800) } },
] }
