import { readable } from '../runText'
import type { Improvement } from '../../hub/improvements'

export const fileOfRequest = (item: Pick<Improvement, 'id' | 'title' | 'research'>): { name: string; text: string } => ({
  name: `${item.id}-${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)}.md`,
  text: `# ${item.title}\n\n${readable(item.research ?? '')}\n`,
})

export const saveFile = ({ name, text }: { name: string; text: string }) => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}
