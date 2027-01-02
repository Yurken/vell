import { useState } from 'react'
import { Dialog, TaskPanel } from '../../shared/ui'
import type { Prepare, Project, Workspace } from '../../shared/model'
import type { Insert } from '../writing/shared'
import type { QuickSelection } from './quickSelection'
import { useCaptureTarget } from './useCaptureTarget'
import { useCaptureQuestion, TemporaryQuestion } from '../preview/TemporaryQuestion'
import { CaptureTarget } from './CaptureTarget'

export function SelectedCapture({
  seed,
  project,
  workspace,
  blocked,
  prepare,
  temporaryKey,
  onInsert,
  onClose,
  clear,
}: {
  seed: QuickSelection
  project: Project
  workspace: Workspace
  blocked: boolean
  prepare: Prepare
  temporaryKey?: string
  onInsert: (item: Insert, onAccepted: () => void) => void
  onClose: () => void
  clear: () => void
}) {
  const transfer = useCaptureQuestion({ workspace, prepare, temporaryKey, blocked })
  const [values, write] = useState(() => seed.items.map((m) => m.text))
  const [clearing, confirmClear] = useState(false)
  const target = useCaptureTarget(workspace, blocked, onClose)
  const source = seed.items[0]?.source
  const paper = project.papers.find((p) => p.id === source?.paperId)
  const items = seed.items.map(({ source, label }, i) => ({
    source,
    label: paper ? paper.title + ' · ' + label : label,
    text: values[i].trim(),
  }))
  const valid = !target.busy && (!source || !!paper) && items.every((i) => i.text)
  const edited = target.choice.name !== '' || values.some((text, i) => text !== seed.items[i].text)
  function draft() {
    if (!valid || !target.current) return
    onInsert(items.length === 1 ? items[0] : { text: '', items }, onClose)
  }
  function ask(translate: boolean) {
    if (!valid || !target.current) return
    transfer.ask({
      prompt: translate ? '翻译以下学术文本，保留引文、术语和数值。' : '请解释摘录中的关键观点。',
      materials: items.map((item) => ({ ...item, captureOrigin: seed.external ? 'external' : 'quick' })),
      isolated: true,
      onAccepted: onClose,
    })
  }
  return (
    <TaskPanel placement="top"
      title="快速摘录"
      onClose={() => {
        if (!target.busy) onClose()
      }}
      draft={target.busy ? undefined : { values, name: target.choice.name }}
    >
      <div className="row">
        <span className="fill cut" title={paper?.title}>
          {source ? project.name + ' · ' + (paper?.title ?? seed.items[0].label) : seed.items[0].label}
        </span>
        <button
          className="btn"
          disabled={target.busy}
          onClick={() => (edited ? confirmClear(true) : clear())}
        >
          清空选区
        </button>
      </div>
      {seed.items.map((m, i) => (
        <div className="stack" key={i}>
          {m.source && <span className="muted">{m.label}</span>}
          <textarea
            className="field"
            rows={seed.items.length === 1 ? 6 : 3}
            aria-label={seed.items.length === 1 ? '摘录内容' : m.label + '摘录内容'}
            data-focus={i === 0 ? '' : undefined}
            disabled={target.busy}
            value={values[i]}
            onChange={(e) => write(values.map((v, j) => (i === j ? e.target.value : v)))}
          />
          {m.source && values[i].trim() !== m.source.quote.trim() && (
            <details>
              <summary>查看原文</summary>
              <blockquote className="quote">{m.source.quote}</blockquote>
            </details>
          )}
        </div>
      ))}
      {source && !paper && <div role="alert">原文已移除，请先恢复文献。</div>}
      {!source && <CaptureTarget target={target} />}
      {target.error && <div role="alert">{target.error}</div>}
      <div className="actions wrap">
        {target.current && (
          <>
            <button className="btn" disabled={!valid} onClick={() => ask(true)}>
              翻译
            </button>
            <button className="btn" disabled={!valid} onClick={() => ask(false)}>
              解读摘录
            </button>
            <button className="btn" disabled={!valid} onClick={draft}>
              用于文稿
            </button>
          </>
        )}
        <button
          className="btn primary"
          disabled={!valid || target.disabled}
          onClick={() => void target.save(items)}
        >
          {items.length > 1 ? '按页存为笔记' : '存为笔记'}
        </button>
      </div>
      {transfer.question && (
        <TemporaryQuestion
          {...transfer.question}
          append={(answer) =>
            write((items) =>
              items.map((text, i) => (i === items.length - 1 ? text.trimEnd() + '\n\n' + answer : text)),
            )
          }
        />
      )}
      {clearing && (
        <Dialog title="清空已编辑的选区？" compact onClose={() => confirmClear(false)}>
          <div className="actions">
            <button className="btn" data-focus onClick={() => confirmClear(false)}>
              继续编辑
            </button>
            <button className="btn" onClick={clear}>
              清空选区
            </button>
          </div>
        </Dialog>
      )}
    </TaskPanel>
  )
}
