import { useEffect, useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import type { Paper } from '../../shared/model'
import { usePaperBytes } from '../workspace/usePapers'
import { usePdfDocument } from '../reader/usePdfDocument'
import { getText } from '../reader/usePdfFind'
import { MetadataChoices } from './MetadataChoices'
import { useVerifiedOriginal } from './useVersionReview'
import { recognize, type Proposal, type Recognized, type Updates } from './recognition'

type Props = {
  paper: Paper
  referenceOnly?: boolean
  form: Record<Recognized, string>
  apply: (changes: Updates) => void
  close: () => void
}

function useProposals(bytes: Uint8Array) {
  const { pdf, unlock, message } = usePdfDocument(bytes)
  const [suggestions, setSuggestions] = useState<Proposal[]>()
  useEffect(() => {
    if (!pdf) return
    let stopped = false
    Promise.all([pdf.getMetadata().catch(() => null), getText(pdf, 1).catch(() => '')])
      .then(([meta, first]) => {
        if (!stopped) setSuggestions(recognize(meta?.info, Object.fromEntries(meta?.metadata ?? []), first))
      })
      .catch(() => {
        if (!stopped) setSuggestions([])
      })
    return () => {
      stopped = true
    }
  }, [pdf])
  return { suggestions, error: unlock ? '文献已加密，无法读取书目信息。' : message }
}

function ReadMetadata({ bytes, ...props }: Props & { bytes: Uint8Array }) {
  const { suggestions, error } = useProposals(bytes)
  if (error) return <p role="alert">{error}</p>
  if (!suggestions) return <span role="status">正在读取元数据和首页…</span>
  const items = props.referenceOnly ? suggestions.filter((t) => t.key !== 'tags') : suggestions
  return <MetadataChoices items={items} fileName={props.paper.fileName} {...props} />
}

export function Recognition(props: Props) {
  return props.referenceOnly ? <VerifiedRecognition {...props} /> : <LibraryRecognition {...props} />
}
function VerifiedRecognition(props: Props) {
  const data = useVerifiedOriginal(props.paper)
  return <RecognitionPreview data={data} {...props} />
}
function LibraryRecognition(props: Props) {
  const data = usePaperBytes(props.paper.id)
  return <RecognitionPreview data={data} {...props} />
}
function RecognitionPreview({ data, ...props }: Props & { data?: { bytes?: Uint8Array; error?: string } }) {
  return (
    <TaskPanel title="离线识别书目" onClose={props.close}>
      {data?.bytes ? (
        <ReadMetadata {...props} bytes={data.bytes} />
      ) : data?.error ? (
        <div role="alert">{data.error}</div>
      ) : (
        <p role="status">正在打开文献…</p>
      )}
    </TaskPanel>
  )
}
