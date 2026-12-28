import { useEffect, useState } from 'react'
import type { Attachment } from '../../shared/model'
import { imageFigure } from './files'

export function useImagePreview(file?: Attachment) {
  const [view, set] = useState<{ id: string; src?: string; error?: string }>()
  const id = file?.id,
    name = file?.name,
    size = file?.size
  useEffect(() => {
    if (!id || !name || size === undefined) return
    let live = true
    void imageFigure({ id, name, size, kind: 'png' }).then(
      (value) => {
        if (live) set({ id, src: value.data })
      },
      () => {
        if (live) set({ id, error: '插图读取失败，请检查实验附件。' })
      },
    )
    return () => {
      live = false
    }
  }, [id, name, size])
  return view?.id === id ? view : undefined
}
