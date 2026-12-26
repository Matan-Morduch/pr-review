import { describe, expect, it } from 'vitest'
import { type Box, boxesMeet, placeOfToast, type Surroundings, toastWidth } from './toastPlace'

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height })
const size = { width: 200, height: 40 }
const wide = (over: Partial<Surroundings> = {}): Surroundings => ({ view: box(0, 0, 1280, 800), side: box(0, 48, 264, 752), avoid: [], typing: false, head: 48, foot: 800, topFirst: false, ...over })
const phone = (over: Partial<Surroundings> = {}): Surroundings => ({ view: box(0, 0, 390, 844), side: null, avoid: [], typing: false, head: 48, foot: 844, topFirst: false, ...over })
const placed = (around: Surroundings, now: Box | null = null) => {
  const { left, top } = placeOfToast(around, size, now)
  return box(left, top, size.width, size.height)
}

describe('a toast on a wide screen', () => {
  it('sits at the bottom left, over the side list and no wider than it', () => {
    expect(placeOfToast(wide(), size)).toEqual({ left: 8, top: 752 })
    expect(toastWidth(wide())).toBe(248)
    expect(toastWidth(wide({ side: null }))).toBe(360)
  })
  it('stays there while you type a comment in the middle', () => {
    expect(placeOfToast(wide({ avoid: [box(300, 600, 700, 200)], typing: true }), size)).toEqual({ left: 8, top: 752 })
  })
  it('moves away from a box that is under it, as in full screen', () => {
    const comment = box(0, 600, 900, 200)
    expect(boxesMeet(placed(wide({ side: null, avoid: [comment], typing: true })), comment)).toBe(false)
  })
  it('stays above what is fixed at the bottom of the side list', () => {
    expect(placed(wide({ foot: 750 })).bottom).toBeLessThan(750)
  })
})

describe('a toast on a phone', () => {
  it('sits above the bar at the bottom', () => {
    expect(placeOfToast(phone({ foot: 746 }), size)).toEqual({ left: 95, top: 698 })
  })
  it('goes to the top while you type at the bottom', () => {
    expect(placeOfToast(phone({ avoid: [box(0, 700, 390, 144)], typing: true }), size).top).toBe(56)
  })
  it('stays inside what the keyboard leaves', () => {
    const comment = box(0, 180, 390, 200)
    const spot = placed(phone({ view: box(0, 0, 390, 400), avoid: [comment], typing: true }))
    expect(boxesMeet(spot, comment)).toBe(false)
    expect(spot.bottom).toBeLessThanOrEqual(400)
  })
  it('keeps the box you type in clear when there is no room beside every box', () => {
    const typed = box(0, 0, 390, 300)
    expect(boxesMeet(placed(phone({ avoid: [typed, box(0, 300, 390, 544)], typing: true })), typed)).toBe(false)
  })
  it('goes to the top over a sheet, whose buttons are at the bottom', () => {
    expect(placeOfToast(phone({ topFirst: true, head: 0 }), size).top).toBe(8)
  })
})

it('a toast that covers nothing stays where it is', () => {
  const now = box(8, 56, 200, 40)
  expect(placed(wide(), now)).toEqual(now)
  expect(placed(wide({ avoid: [box(0, 40, 300, 100)] }), now)).not.toEqual(now)
})
