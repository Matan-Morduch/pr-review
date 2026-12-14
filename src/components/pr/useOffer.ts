import { createContext, useContext } from 'react'
import { OPEN_OFFER, type PrOffer } from '../../factory/prOver'

// Everything on the page that could start or steer a review asks here first. Away from a PR page all of it is offered.
const OfferContext = createContext<PrOffer>(OPEN_OFFER)
export const OfferProvider = OfferContext.Provider
export const useOffer = (): PrOffer => useContext(OfferContext)
