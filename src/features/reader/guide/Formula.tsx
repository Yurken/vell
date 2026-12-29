import { memo, useLayoutEffect, useRef } from 'react'
import { render } from 'katex'

// Native MathML in WKWebView and WebView2. No external fonts, markup or macros.
export const Formula = memo(function Formula({ tex, block = false }: { tex: string; block?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const target = ref.current!
    try {
      if (tex.length > 2048) throw Error()
      render(tex.trim().replace(/^\$+|\$+$/g, ''), target, {
        output: 'mathml',
        displayMode: block,
        trust: false,
        strict: 'error',
        maxExpand: 250,
        maxSize: 8,
        throwOnError: true,
      })
    } catch {
      target.textContent = tex
    }
  }, [tex, block])
  return <span className={block ? 'fg-equation' : 'fg-math'} ref={ref} />
})

export function Prose({ text }: { text: string }) {
  return <>{text.split(/(\$[^$\n]{1,1024}\$)/g).map((p, i) => (i % 2 ? <Formula key={i} tex={p} /> : p))}</>
}
