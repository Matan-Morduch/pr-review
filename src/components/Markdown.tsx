import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { memo, useMemo } from 'react'
import type { RepoLinkResolver } from '../lib/repoLinks'

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName !== 'A') return
  node.setAttribute('target', '_blank')
  node.setAttribute('rel', 'noreferrer noopener')
})

const sanitizeResolving = (html: string, resolveHref: RepoLinkResolver) => {
  const hook = (node: Element) => {
    const attr = node.tagName === 'A' ? 'href' : node.tagName === 'IMG' ? 'src' : null
    const raw = attr && node.getAttribute(attr)
    const link = raw ? resolveHref(raw, node.tagName === 'A' ? 'a' : 'img') : null
    if (!attr || !link) return
    node.setAttribute(attr, link.href)
    if (link.file) node.setAttribute('data-repo-file', link.file)
  }
  DOMPurify.addHook('afterSanitizeAttributes', hook)
  try {
    return DOMPurify.sanitize(html)
  } finally {
    DOMPurify.removeHook('afterSanitizeAttributes', hook)
  }
}

export const Markdown = memo(function Markdown({ html, resolveHref }: { html: string; resolveHref?: RepoLinkResolver }) {
  const safe = useMemo(() => (resolveHref ? sanitizeResolving(html, resolveHref) : DOMPurify.sanitize(html)), [html, resolveHref])
  return <div className="markdown-body" dangerouslySetInnerHTML={{ __html: safe }} />
})

export const ClaudeText = memo(function ClaudeText({ text }: { text: string }) {
  const html = useMemo(() => marked.parse(text, { async: false, gfm: true, breaks: true }), [text])
  return <Markdown html={html} />
})

export const MarkdownDoc = memo(function MarkdownDoc({ text, resolveHref }: { text: string; resolveHref?: RepoLinkResolver }) {
  const html = useMemo(() => marked.parse(text, { async: false, gfm: true, breaks: false }), [text])
  return <Markdown html={html} resolveHref={resolveHref} />
})

export const InlineMarkdown = memo(function InlineMarkdown({ text }: { text: string }) {
  const safe = useMemo(() => DOMPurify.sanitize(marked.parseInline(text, { async: false, gfm: true })), [text])
  return <span dangerouslySetInnerHTML={{ __html: safe }} />
})
