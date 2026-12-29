import { useLayoutEffect, useRef, useState } from 'react'
import type { Prepare } from '../../shared/model'
import { useLatest } from '../../shared/useLatest'
import { recognize, ocrQuestion, type Input } from './ocr'

export type OcrProps = {
  image: Input
  append: (text: string) => void
  action: string
  prepare?: Prepare
  close: () => void
  disabled?: boolean
  onResult?: (text: string | undefined) => void
  onPending?: (pending: boolean) => void
}

export function useOcr({ image, append, prepare, close, disabled, onResult, onPending }: OcrProps) {
  const [language, setLanguage] = useState('auto')
  const [text, setText] = useState<string>()
  const [error, fail] = useState('')
  const [pending, wait] = useState(false)
  const task = useRef<AbortController | undefined>(undefined)
  const consumed = useRef(false)
  const approval = useRef<symbol | undefined>(undefined)
  const report = useLatest({ onResult, onPending })
  const input = image instanceof File ? image : image.pdf
  const source = image instanceof File ? undefined : image.source
  const area =
    source &&
    JSON.stringify([
      source.paperId,
      source.page,
      source.rect?.x,
      source.rect?.y,
      source.rect?.w,
      source.rect?.h,
    ])
  useLayoutEffect(() => {
    const handlers = report.current
    setText(undefined)
    fail('')
    wait(false)
    return () => {
      approval.current = undefined
      task.current?.abort()
      task.current = undefined
      handlers.onPending?.(false)
      handlers.onResult?.(undefined)
    }
  }, [input, area, report])

  function change(value?: string) {
    consumed.current = value === undefined
    approval.current = undefined
    setText(value)
    onResult?.(value)
  }
  function stop() {
    task.current?.abort()
    task.current = undefined
    wait(false)
    onPending?.(false)
  }
  async function start() {
    if (task.current || disabled) return
    const controller = new AbortController()
    task.current = controller
    wait(true)
    onPending?.(true)
    fail('')
    try {
      const result = await recognize(image, language, controller.signal)
      if (!controller.signal.aborted) change(result)
    } catch (e) {
      if (!controller.signal.aborted)
        fail(typeof e === 'string' ? e : e instanceof Error ? e.message : '识别失败，请重新选择区域。')
    } finally {
      if (task.current === controller) stop()
    }
  }
  function ask(translate: boolean) {
    if (!prepare || !text?.trim() || disabled || task.current || consumed.current) return
    const id = Symbol()
    approval.current = id
    consumed.current = true
    // The confirmation dialog owns input after this event. Cancelling it keeps the result usable.
    queueMicrotask(() => {
      if (approval.current === id) consumed.current = false
    })
    prepare(
      ocrQuestion(image, text, translate, () => {
        if (approval.current !== id) return
        approval.current = undefined
        consumed.current = true
        close()
      }),
    )
  }
  function accept() {
    if (!text?.trim() || disabled || task.current || consumed.current) return
    consumed.current = true
    append(text.trim())
    change(undefined)
  }
  return { language, setLanguage, text, change, error, pending, stop, start, ask, accept }
}
