import { useState, useEffect } from 'react'
import type { Source } from '../../shared/model'
import { blockFigure, figureFor, type FigureInput } from './figures'

type Props = { source: Source } | { block: FigureInput }

function useFigure(key: string) {
  const [result, set] = useState<{ key: string; data?: string; error?: string }>()
  useEffect(() => {
    let active = true
    const figure = JSON.parse(key) as Props
    const loading = 'source' in figure ? figureFor(figure.source) : blockFigure(figure.block)
    void loading.then(
      ({ data }) => {
        if (active) set({ key, data })
      },
      (error: unknown) => {
        if (active) set({ key, error: error instanceof Error ? error.message : '插图不可用，请检查原件。' })
      },
    )
    return () => {
      active = false
    }
  }, [key])
  return {
    result: result?.key === key ? result : undefined,
    failed: () => set({ key, error: '插图无法显示，请检查原件。' }),
  }
}

export function Figure(props: Props) {
  // Workspace edits can replace the whole block. A caption change alone never
  // needs to decode the image again, and a replacement never shows the old PNG.
  const { source, image, figure, runId, section, embedded, web }: FigureInput =
    'block' in props ? props.block : props
  const key = JSON.stringify(
    'block' in props ? { block: { image, source, figure, runId, section, embedded, web } } : { source },
  )
  const { result, failed } = useFigure(key)
  if (!result) return <p className="muted">正在读取插图…</p>
  if (!result.data) return <p role="alert">{result.error}</p>
  return (
    <img
      style={{
        objectFit: 'contain',
        maxWidth: '100%',
        maxHeight: 'var(--figure-height, 310px)',
        display: 'block',
        margin: '0 auto var(--figure-gap, 14px)',
      }}
      src={result.data}
      onError={failed}
      alt={
        image
          ? (embedded ? '嵌入插图 · ' : '实验插图 · ') + image.name
          : '原文插图 · 第 ' + source?.page + ' 页'
      }
    />
  )
}
