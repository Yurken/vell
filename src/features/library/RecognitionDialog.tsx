import { useEffect, useState } from 'react'
import { Dialog } from '../../shared/ui'
import type { Paper } from '../../shared/model'
import { usePaperBytes } from '../workspace/usePapers'
import { usePdfDocument } from '../reader/usePdfDocument'
import { getText } from '../reader/usePdfFind'
import { fieldNames, recognize, type Proposal, type Recognized, type Updates } from './recognition'

type Props = {
  paper: Paper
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

function Preview({ paper, form, apply, close, items }: Props & { items: Proposal[] }) {
  const [checked, setChecked] = useState<Updates>(() => {
    const next: Updates = {}
    const multiple = items.filter((t) => t.key === 'doi').length > 1
    for (const { key, value } of items) {
      if (key === 'doi' && multiple) continue
      if (!form[key] || (key === 'title' && form.title === paper.fileName.replace(/\.pdf$/i, '')))
        next[key] = value
    }
    return next
  })
  const changes = items.filter((item) => item.value !== form[item.key])
  return (
    <>
      <div className="lib-duplicates">
        {!changes.length && (
          <p className="muted">{items.length ? '书目信息已一致。' : '未识别到可用的书目信息。'}</p>
        )}
        {changes.map(({ key, value, from }) => (
          <label className="list-row lib-recognition" key={key + value}>
            <input
              type="checkbox"
              aria-label={fieldNames[key] + ' · ' + value}
              checked={checked[key] === value}
              onChange={(e) => {
                const next = { ...checked }
                if (e.target.checked) next[key] = value
                else delete next[key]
                setChecked(next)
              }}
            />
            <span className="fill">
              <span className="lib-meta">
                {fieldNames[key]} · {from}
              </span>
              <span>{value}</span>
              {form[key] && <span className="lib-meta">原值 · {form[key]}</span>}
            </span>
          </label>
        ))}
      </div>
      <div className="actions">
        <button className="btn" onClick={close}>
          返回
        </button>
        <button
          className="btn primary"
          disabled={!changes.some((t) => checked[t.key] === t.value)}
          onClick={() => apply(checked)}
        >
          填入选中字段
        </button>
      </div>
    </>
  )
}

function ReadMetadata({ bytes, ...props }: Props & { bytes: Uint8Array }) {
  const { suggestions, error } = useProposals(bytes)
  if (error) return <p role="alert">{error}</p>
  if (!suggestions) return <span role="status">正在读取元数据和首页…</span>
  return <Preview items={suggestions} {...props} />
}

export function Recognition(props: Props) {
  const data = usePaperBytes(props.paper.id)
  return (
    <Dialog title="离线识别书目" onClose={props.close}>
      {data?.bytes ? (
        <ReadMetadata {...props} bytes={data.bytes} />
      ) : data?.error ? (
        <div role="alert">{data.error}</div>
      ) : (
        <p role="status">正在打开文献…</p>
      )}
    </Dialog>
  )
}
