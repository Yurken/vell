import { useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { TaskPanel } from '../../shared/ui'
import type { Project, Source } from '../../shared/model'
import { sameSource } from '../research/shared'
import { usePaperBytes } from '../workspace/usePapers'
import { usePdfDocument } from '../reader/usePdfDocument'
import { usePageWidth, useSheet } from '../reader/usePdfPage'
import { PdfUnlock } from './FileMaterials'

type Props = {
  project: Project
  choices: Source[]
  selected: Source[]
  add: (source: Source) => void
}

export function PlanMaterials({ project, choices, selected, add }: Props) {
  const [index, choose] = useState<number>()
  const available = choices.filter(
    (choice) =>
      project.papers.some((p) => p.id === choice.paperId) &&
      !selected.some((source) => sameSource(choice, source)),
  )
  if (!available.length) return null
  const source = index === undefined ? undefined : available[index]
  const close = () => choose(undefined)
  const confirm = () => {
    if (source) add(source)
    close()
  }
  return (
    <>
      <button className="btn" onClick={() => choose(0)}>
        关联本轮原文 · {available.length}
      </button>
      {source && (
        <TaskPanel title="核对原文" onClose={close}>
          <select
            className="field"
            aria-label="本轮原文"
            value={index}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {available.map((item, i) => (
              <option key={i} value={i}>
                {project.papers.find((p) => p.id === item.paperId)?.title} · 第 {item.page} 页
                {item.quote.trim() && ' · ' + item.quote.slice(0, 36)}
              </option>
            ))}
          </select>
          {source.quote.trim() ? (
            <>
              <p className="quote">{source.quote}</p>
              <Confirm close={close} confirm={confirm} />
            </>
          ) : (
            <CheckPage key={source.paperId} source={source} close={close} confirm={confirm} />
          )}
        </TaskPanel>
      )}
    </>
  )
}

type Actions = { close: () => void; confirm: () => void }
function Confirm({ close, confirm }: Actions) {
  return (
    <div className="actions">
      <button className="btn" onClick={close}>
        取消
      </button>
      <button className="btn primary" onClick={confirm}>
        关联为参考
      </button>
    </div>
  )
}

function CheckPage({ source, ...actions }: { source: Source } & Actions) {
  const data = usePaperBytes(source.paperId)
  if (data?.error)
    return (
      <span className="red" role="alert">
        {data.error}
      </span>
    )
  if (!data?.bytes) return <span role="status">正在打开文献…</span>
  return <OpenPage bytes={data.bytes} page={source.page} {...actions} />
}

function OpenPage({ bytes, page, ...actions }: { bytes: Uint8Array; page: number } & Actions) {
  const { pdf, message, unlock } = usePdfDocument(bytes)
  if (unlock) return <PdfUnlock unlock={unlock} message={message} />
  if (message)
    return (
      <span className="red" role="alert">
        {message}
      </span>
    )
  if (!pdf) return <span role="status">正在打开文献…</span>
  if (page > pdf.numPages)
    return (
      <span className="red" role="alert">
        对应页码超出原文范围。
      </span>
    )
  return <Original key={page} pdf={pdf} page={page} {...actions} />
}

function Original({ pdf, page, ...actions }: { pdf: PDFDocumentProxy; page: number } & Actions) {
  const { ref, width } = usePageWidth()
  const { sheet, current, issue, retry } = useSheet({ pdf, page, zoom: 100, width, paired: false })
  return (
    <>
      <div ref={ref} className="scroller results" aria-label={'原文 · 第 ' + page + ' 页'}>
        {issue ? (
          <button className="btn" onClick={retry}>
            {issue} 重试
          </button>
        ) : (
          !current && <span role="status">正在读取原文…</span>
        )}
        <div hidden={!current || !!issue} className="rd-sheet">
          <div ref={sheet} className="rd-page" />
        </div>
      </div>
      {current && !issue && <Confirm {...actions} />}
    </>
  )
}
