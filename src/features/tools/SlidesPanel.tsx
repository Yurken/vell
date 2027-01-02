import { ChevronRight, Image } from 'lucide-react'
import { useMemo, useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import type { Draft } from '../../shared/model'
import { Figure } from '../writing/Figure'
import { projectNames } from '../workspace/projectNames'
import { outline, type SlidePage, type SlidePassage } from './outline'
import { useTools } from './useTools'
import type { ToolProps } from './Tools'
import './slides.css'

type Props = Pick<ToolProps, 'project' | 'notify' | 'pick'> & { close: () => void }

function PreviewPage({
  page,
  number,
  draft,
  busy,
  locate,
}: {
  page: SlidePage
  number: number
  draft: Draft
  busy: boolean
  locate: (passage: SlidePassage) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const figure = page.figureIndex === undefined ? undefined : draft.blocks[page.figureIndex]
  return (
    <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary className="list-row">
        <ChevronRight aria-hidden />
        <span className="muted">第 {number} 页</span>
        <span className="fill cut">
          {page.heading}
          {page.lines[0] && ' · ' + page.lines[0]}
        </span>
        {figure && <Image aria-label="插图" />}
      </summary>
      {expanded && (
        <div className="stack slides-content">
          <strong>{page.heading}</strong>
          {figure && <Figure block={figure} />}
          {page.lines.some(Boolean) && <p>{page.lines.join('\n\n')}</p>}
          {!!page.refs.length && <p className="muted">{page.refs.join('\n')}</p>}
          <div className="row wrap">
            {page.passages.map((passage) => (
              <button className="link" key={passage.index} disabled={busy} onClick={() => locate(passage)}>
                查看第 {passage.index + 1} 段
              </button>
            ))}
          </div>
        </div>
      )}
    </details>
  )
}

export default function SlidesPanel({ project, notify, pick, close }: Props) {
  const [draftId, choose] = useState(project.draftId)
  const draft = project.drafts.find((item) => item.id === draftId)
  const names = projectNames(project.drafts.map(({ id, title }) => ({ id, name: title })))
  const pages = useMemo(() => (draft ? outline(project, draft) : []), [project, draft])
  const { busy, save, error, setError } = useTools(project, notify)

  function locate({ index, blockId, offset, length }: SlidePassage) {
    if (busy || !draft) return
    const target = draft.blocks[index]
    if (target?.id !== blockId || target.text.length < offset + length)
      return setError('段落已变更，请重新选择。')
    close()
    pick({
      tab: 'write',
      title: target.text,
      category: '文稿',
      draftId,
      passage: { blockId, offset, length },
    })
  }

  return (
    <TaskPanel placement="wide"
      title="生成 PPT"
      onClose={() => {
        if (!busy) close()
      }}
    >
      <select
        aria-label="选择文稿"
        className="field"
        data-focus
        value={draft?.id ?? ''}
        disabled={busy}
        onChange={(e) => {
          choose(e.target.value)
          setError('')
        }}
      >
        {!draft && (
          <option value="" disabled>
            文稿已移除，请重新选择
          </option>
        )}
        {project.drafts.map((item) => (
          <option key={item.id} value={item.id}>
            {names.get(item.id)}
          </option>
        ))}
      </select>
      {draft &&
        (pages.length ? (
          <div className="scroller results slides-preview" key={draftId}>
            <div className="list-row">
              <span className="muted">封面</span>
              <span className="fill cut" title={project.name + ' · ' + draft.title}>
                {project.name} · {draft.title}
              </span>
            </div>
            {pages.map((page, index) => (
              <PreviewPage
                key={index}
                page={page}
                number={index + 1}
                draft={draft}
                busy={busy}
                locate={locate}
              />
            ))}
          </div>
        ) : (
          <p>当前文稿没有可导出的正文。</p>
        ))}
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
      <div className="actions">
        <span role="status" className="fill muted">
          {busy ? '正在生成…' : pages.length ? '含封面共 ' + (pages.length + 1) + ' 页' : ''}
        </span>
        <button className="btn" disabled={busy} onClick={close}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={busy || !draft || !pages.length}
          onClick={() => void save('pptx', false, draftId)}
        >
          导出 PowerPoint
        </button>
      </div>
    </TaskPanel>
  )
}
