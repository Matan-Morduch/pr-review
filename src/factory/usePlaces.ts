import { useMemo } from 'react'
import { useHub } from '../hub/useHub'
import { type MoreTickets, type Places, placesOf } from './projectOf'
import { useResource } from './shell/api'

// Names and parents for every page, worked out the same way as on the server.
// `ready` is false until both answers are here: before that a sub-ticket can look like a project.
export const usePlaces = (): Places & { ready: boolean } => {
  const { hub } = useHub()
  const { data, error } = useResource<MoreTickets>('/inbox/places')
  const projects = hub?.projects
  return useMemo(() => ({ ...placesOf(projects ?? [], data ?? {}), ready: projects !== undefined && (data !== null || error !== null) }), [projects, data, error])
}
