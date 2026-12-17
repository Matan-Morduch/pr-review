import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { memo, useMemo } from 'react'

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName !== 'A') return
  node.setAttribute('target', '_blank')
  node.setAttribute('rel', 'noreferrer noopener')
})

export const Markdown = memo(function Markdown({ html }: { html: string }) {
  const safe = useMemo(() => DOMPurify.sanitize(html), [html])
  return <div className="markdown-body" dangerouslySetInnerHTML={{ __html: safe }} />
})

export const ClaudeText = memo(function ClaudeText({ text }: { text: string }) {
  const html = useMemo(() => marked.parse(text, { async: false, gfm: true, breaks: true }), [text])
  return <Markdown html={html} />
})

export const MarkdownDoc = memo(function MarkdownDoc({ text }: { text: string }) {
  const html = useMemo(() => marked.parse(text, { async: false, gfm: true, breaks: false }), [text])
  return <Markdown html={html} />
})

export const InlineMarkdown = memo(function InlineMarkdown({ text }: { text: string }) {
  const safe = useMemo(() => DOMPurify.sanitize(marked.parseInline(text, { async: false, gfm: true })), [text])
  return <span dangerouslySetInnerHTML={{ __html: safe }} />
})
