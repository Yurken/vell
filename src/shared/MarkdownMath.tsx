import { memo, useLayoutEffect, useRef } from 'react'
import { render } from 'katex'

export function renderMarkdownMath(el: HTMLElement, text: string, block: boolean) {
  try {
    const tex = block || text.startsWith('\\(') ? text.slice(2, -2) : text.slice(1, -1)
    if (tex.length > 2048) throw Error()
    render(tex.trim(), el, {
      output: 'mathml',
      displayMode: block,
      trust: false,
      strict: 'error',
      maxExpand: 250,
      maxSize: 8,
      throwOnError: true,
    })
  } catch {
    el.textContent = text
  }
}

export default memo(function MarkdownMath({ text, block }: { text: string; block: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    renderMarkdownMath(ref.current!, text, block)
  }, [text, block])
  return <span ref={ref} className={block ? 'markdown-equation' : 'markdown-math'} />
})
