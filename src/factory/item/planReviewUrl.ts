import { useEffect, useState } from 'react'
import { openPage } from '../../lib/pageHistory'
import { REVIEW_PARTS, type ReviewPart } from '../../work/planReview'

export interface ReviewPlace {
  part: ReviewPart
  row: string | null
}

const ROW = /^(spec|plan|tasks|split|slices|design)-[0-9a-f]{10}(-\d{1,4})?$/

export const reviewPlaceOf = (search: string): ReviewPlace | null => {
  const params = new URLSearchParams(search)
  const part = params.get('review')
  if (!part || !(REVIEW_PARTS as readonly string[]).includes(part)) return null
  const row = params.get('row')
  return { part: part as ReviewPart, row: row && ROW.test(row) ? row : null }
}

export const withReviewPlace = (search: string, place: ReviewPlace | null): string => {
  const params = new URLSearchParams(search)
  params.delete('review')
  params.delete('row')
  if (place) {
    params.set('review', place.part)
    if (place.row) params.set('row', place.row)
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

const EVENT = 'pr-review:plan-review'
const tell = () => window.dispatchEvent(new Event(EVENT))

// Opening is a page of its own, so Back closes it; moving inside it only rewrites the address.
export const openPlanReview = (part: ReviewPart, row: string | null = null) => {
  openPage(withReviewPlace(window.location.search, { part, row }))
  window.history.replaceState({ ...(window.history.state as object | null), planReview: true }, '')
  tell()
}

export const movePlanReview = (place: ReviewPlace) => {
  window.history.replaceState(window.history.state, '', withReviewPlace(window.location.search, place) || window.location.pathname)
  tell()
}

export const closePlanReview = () => {
  if ((window.history.state as { planReview?: boolean } | null)?.planReview) return window.history.back()
  window.history.replaceState(window.history.state, '', withReviewPlace(window.location.search, null) || window.location.pathname)
  tell()
}

export const useReviewPlace = (): ReviewPlace | null => {
  const [place, setPlace] = useState(() => reviewPlaceOf(window.location.search))
  useEffect(() => {
    const read = () => setPlace(reviewPlaceOf(window.location.search))
    window.addEventListener('popstate', read)
    window.addEventListener(EVENT, read)
    return () => {
      window.removeEventListener('popstate', read)
      window.removeEventListener(EVENT, read)
    }
  }, [])
  return place
}
