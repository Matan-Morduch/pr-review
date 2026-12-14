export type TreeNode =
  | { type: 'dir'; name: string; path: string; children: TreeNode[] }
  | { type: 'file'; name: string; path: string; index: number }

type DirNode = Extract<TreeNode, { type: 'dir' }>

const compact = (node: TreeNode): TreeNode => {
  if (node.type === 'file') return node
  const children = node.children.map(compact)
  const only = children[0]
  if (children.length === 1 && only.type === 'dir') {
    return { ...only, name: `${node.name}/${only.name}` }
  }
  return { ...node, children }
}

const dirsFirst = (nodes: TreeNode[]): TreeNode[] => [
  ...nodes.filter((node) => node.type === 'dir'),
  ...nodes.filter((node) => node.type === 'file'),
]

const sortTree = (nodes: TreeNode[]): TreeNode[] =>
  dirsFirst(nodes).map((node) => (node.type === 'dir' ? { ...node, children: sortTree(node.children) } : node))

export const buildTree = (files: { path: string; index: number }[]): TreeNode[] => {
  const root: DirNode = { type: 'dir', name: '', path: '', children: [] }
  for (const file of files) {
    const parts = file.path.split('/')
    const name = parts.pop() ?? file.path
    let dir = root
    for (const part of parts) {
      const dirPath = dir.path ? `${dir.path}/${part}` : part
      let next = dir.children.find((child): child is DirNode => child.type === 'dir' && child.path === dirPath)
      if (!next) {
        next = { type: 'dir', name: part, path: dirPath, children: [] }
        dir.children.push(next)
      }
      dir = next
    }
    dir.children.push({ type: 'file', name, path: file.path, index: file.index })
  }
  return sortTree(root.children.map(compact))
}

const flatten = (nodes: TreeNode[]): number[] => nodes.flatMap((node) => (node.type === 'dir' ? flatten(node.children) : [node.index]))

// The order of the file tree, which is also GitHub's: in each folder, its folders before its files.
export const treeOrder = (files: readonly { path: string }[]): number[] => flatten(buildTree(files.map((file, index) => ({ path: file.path, index }))))
