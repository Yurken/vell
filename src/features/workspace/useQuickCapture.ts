import { useEffect, useState } from 'react'
import type { Prepare, Workspace } from '../../shared/model'
import type { Insert } from '../writing/shared'
import { useCaptureTarget } from './useCaptureTarget'

export type QuickCaptureProps = {
  image?: File
  webFile?: File
  workspace: Workspace
  blocked: boolean
  temporaryKey?: string
  prepare: Prepare
  onInsert?: (item: Insert, onAccepted: () => void) => void
  onClose: () => void
}

const appendText = (text: string, value?: string) =>
  [text.trimEnd(), value?.trim()].filter(Boolean).join('\n\n')
export function useQuickCapture({
  workspace,
  blocked,
  image,
  webFile,
  onClose,
  prepare,
  onInsert,
}: QuickCaptureProps) {
  const target = useCaptureTarget(workspace, blocked, onClose)
  const [web, selectWeb] = useState(!!webFile)
  const [text, setText] = useState('')
  const [title, setTitle] = useState('')
  const [file, setFile] = useState(image)
  const [preview, setPreview] = useState('')
  const [ocr, setOcr] = useState<string>()
  const [reading, setReading] = useState(false)
  const locked = target.busy || reading
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function attach(next?: File) {
    if (locked) return
    if (ocr?.trim()) setText((t) => appendText(t, ocr))
    setOcr(undefined)
    setFile(next)
    setPreview('')
  }
  function save() {
    if (locked) return
    const name = title.trim() || '截图 ' + new Date().toLocaleDateString('sv-SE')
    const content = appendText(text, ocr).trim()
    if (!content && !file) return
    return target.save([{ text: content || name }], file ? { file, name } : undefined)
  }
  function ask(translate: boolean) {
    if (!target.current || locked || file || !text.trim()) return
    prepare({
      prompt: translate ? '翻译以下学术文本，保留引文、术语和数值。' : '请解释摘录中的关键观点。',
      materials: [{ label: '快速摘录', text: text.trim(), captureOrigin: 'quick' }],
      isolated: true,
      onAccepted: onClose,
    })
  }
  function insert() {
    if (!target.current || locked || file || !text.trim()) return
    onInsert?.({ text: text.trim() }, onClose)
  }
  const draft = { text, title, ocr, attached: !!file && file !== image, name: target.choice.name }
  return {
    target,
    text,
    setText,
    file,
    attach,
    title,
    setTitle,
    preview,
    locked,
    web,
    selectWeb,
    setOcr,
    setReading,
    append: (v: string) => setText((t) => appendText(t, v)),
    save,
    ask,
    insert,
    draft,
  }
}
