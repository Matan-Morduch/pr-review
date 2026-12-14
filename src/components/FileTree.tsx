import { CheckIcon, ChevronDownIcon, ChevronRightIcon, FileDiffIcon, FileDirectoryFillIcon, SearchIcon } from '@primer/octicons-react'
import { type CSSProperties, memo, useMemo, useState } from 'react'
import type { PrFile } from '../api'
import { buildTree, type TreeNode } from '../lib/tree'
import type { AnswerMark } from '../review/answerMarks'
import { AnswerDot } from './AnswerDot'

interface Props {
  files: PrFile[]
  progress: { done: number; total: number }[]
  onSelect: (index: number) => void
  answers?: ReadonlyMap<string, AnswerMark>
}

export const FileTree = memo(function FileTree({ files, progress, onSelect, answers }: Props) {
  const [filter, setFilter] = useState('')
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())

  const tree = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    return buildTree(
      files
        .map((file, index) => ({ path: file.path, index }))
        .filter((file) => file.path.toLowerCase().includes(needle)),
    )
  }, [files, filter])

  const toggle = (path: string) =>
    setClosed((current) => {
      const next = new Set(current)
      if (!next.delete(path)) next.add(path)
      return next
    })

  const renderNode = (node: TreeNode, depth: number) => {
    const indent = { '--depth': depth } as CSSProperties
    if (node.type === 'dir') {
      const isClosed = closed.has(node.path)
      return (
        <li key={`d:${node.path}`}>
          <button className="tree-row" style={indent} onClick={() => toggle(node.path)} title={node.path}>
            <span className="tree-chevron">{isClosed ? <ChevronRightIcon size={12} /> : <ChevronDownIcon size={12} />}</span>
            <span className="tree-icon tree-dir">
              <FileDirectoryFillIcon size={16} />
            </span>
            <span className="tree-name">{node.name}</span>
          </button>
          {!isClosed && <ul>{node.children.map((child) => renderNode(child, depth + 1))}</ul>}
        </li>
      )
    }
    const { done, total } = progress[node.index]
    const isDone = done === total
    return (
      <li key={`f:${node.path}`}>
        <button
          className={`tree-row${isDone ? ' tree-done' : ''}`}
          style={indent}
          onClick={() => onSelect(node.index)}
          title={node.path}
        >
          <span className={`tree-icon tree-${files[node.index].status}`}>
            <FileDiffIcon size={16} />
          </span>
          <span className="tree-name">{node.name}</span>
          <AnswerDot mark={answers?.get(node.path)} />
          {isDone && (
            <span className="tree-check">
              <CheckIcon size={12} />
            </span>
          )}
          {!isDone && done > 0 && (
            <span className="tree-count">
              {done}/{total}
            </span>
          )}
        </button>
      </li>
    )
  }

  return (
    <nav className="file-nav">
      <label className="filter">
        <SearchIcon size={16} />
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Filter files…"
          spellCheck={false}
        />
      </label>
      {tree.length > 0 && <ul className="tree">{tree.map((node) => renderNode(node, 0))}</ul>}
      {tree.length === 0 && <div className="tree-empty">No files match.</div>}
    </nav>
  )
})
