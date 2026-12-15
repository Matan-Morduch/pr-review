import type { Place } from '../projectOf'
import { featureId } from '../ids'
import { itemLink } from '../shell/routes'

export const backOf = ({ project }: Place, ticket: string | null): { label: string; href: string } | null =>
  project && project.id !== ticket ? { label: project.name || project.id, href: itemLink(featureId(project.id)) } : null
