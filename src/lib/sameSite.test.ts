import { expect, it } from 'vitest'
import { isFromAnotherSite } from '../../server/sameSite.ts'

it('lets only its own pages, scripts and the Mac app change something', () => {
  const from = (origin: string | undefined, host: string, method = 'POST', site?: string) => isFromAnotherSite(method, { origin, host, 'sec-fetch-site': site })
  expect(from('http://homebox:5199', 'homebox:5199')).toBe(false)
  expect(from('https://homebox.tail1.ts.net', 'homebox.tail1.ts.net')).toBe(false)
  expect(from('https://homebox.tail1.ts.net', 'homebox.tail1.ts.net:443')).toBe(false)
  expect(from('http://HOMEBOX:5199', 'homebox:5199')).toBe(false)
  expect(from(undefined, 'homebox:5199')).toBe(false)
  expect(from('https://evil.example', 'homebox:5199')).toBe(true)
  expect(from('http://localhost:3000', 'localhost:5199')).toBe(true)
  expect(from('null', 'homebox:5199')).toBe(true)
  expect(from(undefined, 'homebox:5199', 'DELETE', 'cross-site')).toBe(true)
  expect(from('https://evil.example', 'homebox:5199', 'GET')).toBe(false)
})
