import { useMemo } from 'react'
import { useHub } from '../hub/useHub'
import { type MoreTickets, type Places, placesOf } from './projectOf'
import { useResource } from './shell/api'

// Names and parents for every page, worked out the same way as on the server.
export const usePlaces = (): Places => {
  const { hub } = useHub()
  const { data } = useResource<MoreTickets>('/inbox/places')
  const projects = hub?.projects
  return useMemo(() => placesOf(projects ?? [], data ?? {}), [projects, data])
}
