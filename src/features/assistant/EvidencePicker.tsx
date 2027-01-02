import { TaskPanel } from '../../shared/ui'
import type { Project, Message } from '../../shared/model'
import type { AnswerEvidence } from '../writing/answerEvidence'
import { useAnswerEvidence } from './useAnswerEvidence'

type Props = { project: Project; message: Message; close: () => void; accept: (e: AnswerEvidence) => void }
export default function EvidencePicker({ project, message, close, accept }: Props) {
  const s = useAnswerEvidence(project, message)
  const { web } = s.evidence
  const papers = message.materialSources ?? (message.source ? [message.source] : [])
  const pages = message.webChoices ?? (message.web ? [message.web] : [])
  return (
    <TaskPanel title="选择出处" onClose={close}>
      <div className="scroller results stack answer-evidence">
        <label className="row">
          <input type="radio" name="attribution" checked={!s.count} onChange={s.none} />
          不附引用
        </label>
        {pages.map((page) => (
          <label className="row" key={page.id}>
            <input
              type="radio"
              name="web-source"
              checked={page.id === web?.id}
              onChange={() => s.chooseWeb(page)}
            />
            <span className="fill scope-label">
              网页 · {page.title}
              <span className="quote citation-quote">{page.quote}</span>
            </span>
          </label>
        ))}
        {web && (
          <button className="ghost" onClick={() => s.chooseWeb(undefined)}>
            移除网页引用
          </button>
        )}
        {papers.map((p, i) => {
          const title = s.papers.get(p.paperId)
          const checked = s.selectedSource(p)
          return (
            <label className="row" key={i}>
              <input
                type="checkbox"
                disabled={!title && !checked}
                checked={checked}
                onChange={() => s.chooseSource(p)}
              />
              <span className="fill scope-label">
                {title ?? '文献已移除'} · 第 {p.page} 页
                {p.quote && <span className="quote citation-quote">{p.quote}</span>}
              </span>
            </label>
          )
        })}
        {s.experiments?.map((item) => (
          <label className="row" key={item.id}>
            <input type="checkbox" disabled={item.disabled} checked={item.checked} onChange={item.toggle} />
            <span className="fill scope-label">
              实验 · {item.title}
              <span className="quote citation-quote">{item.value}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="actions">
        <span className="fill muted" aria-live="polite">
          {s.changed && !s.loading
            ? '已选资料有变化，请重新选择。'
            : s.count
              ? '已选 ' + s.count + ' 项'
              : ''}
        </span>
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={s.changed || s.loading} onClick={() => accept(s.evidence)}>
          确认选择
        </button>
      </div>
    </TaskPanel>
  )
}
