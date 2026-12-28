import { useState, useEffect } from 'react'
import type { Source } from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import { figureFor } from './figures'

export function Figure({ source }: { source: Source }) {
  const [data, set] = useState<string>()
  const key = anchorKey(source)
  useEffect(() => {
    let active = true
    const [paperId, page, start, end, quote, x, y, w, h] = JSON.parse(key)
    void figureFor({ paperId, page, start, end, quote, rect: { x, y, w, h } }).then(
      (result) => {
        if (active) set(result.data)
      },
      () => {
        if (active) set('')
      },
    )
    return () => {
      active = false
    }
  }, [key])
  if (data === undefined) return <p className="muted">正在读取插图…</p>
  if (!data) return <p role="alert">插图不可用，请检查原件。</p>
  return (
    <img
      style={{
        objectFit: 'contain',
        maxWidth: '100%',
        maxHeight: 310,
        display: 'block',
        margin: '0 auto 14px',
      }}
      src={data}
      alt={'原文插图 · 第 ' + source.page + ' 页'}
    />
  )
}
