import { modelLabel } from './profiles'
import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { Project } from '../../shared/model'
import { Dialog, TaskPanel, IconButton } from '../../shared/ui'
import { conversations, mixedModels, shorten, summarizeUsage, usageLabel } from './shared'
import type { Assistant } from './useAssistant'

type Props = { project: Project; assistant: Assistant; onClose: () => void }

export function HistoryDialog({ project, assistant, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<{ id?: string; title?: string }>()
  const search = query.toLowerCase().trim()
  const groups = conversations(project.messages).filter(
    ([, messages]) =>
      !search ||
      messages.some((m) =>
        [
          m.question,
          m.answer,
          modelLabel(m),
          m.proposal?.text,
          ...(m.visuals ?? []).map((v) => v.input.title),
        ].some((text) => text?.toLowerCase().includes(search)),
      ),
  )
  const totals = summarizeUsage(project.messages)
  const close = () => (target ? setTarget(undefined) : onClose())

  const Panel = target ? Dialog : TaskPanel
  return (
    <Panel
      title={target ? (target.id !== undefined ? '删除这个会话？' : '清空项目任务记录？') : '任务记录'}
      onClose={close}
    >
      {target ? (
        <>
          {target.title && <p className="quote">{target.title}</p>}
          <div className="field-group">
            <p>
              {target.id !== undefined ? '这个会话' : '当前项目的全部会话'}、其中的建议和用量记录将被删除。
            </p>
            <p className="hint">已保存的文稿、出处、笔记、绘图、思维导图、研读和项目记忆不受影响。</p>
          </div>
          <div className="actions">
            <button className="btn" data-focus onClick={close}>
              取消
            </button>
            <button
              className="btn red"
              disabled={!!assistant.running}
              onClick={() => {
                assistant.removeConversation(target.id)
                setTarget(undefined)
                setQuery('')
              }}
            >
              确认删除
            </button>
          </div>
        </>
      ) : (
        <>
          <input
            type="search"
            className="field"
            data-focus
            aria-label="查找任务"
            placeholder="查找任务、结果、图名或模型"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="scroller results">
            {!groups.length && (
              <p className="muted">{project.messages.length ? '没有匹配的任务' : '暂无任务记录'}</p>
            )}
            {groups.map(([id, group]) => {
              const last = group.at(-1)!
              const title = group[0].question
              return (
                <div className="row chat-entry" key={id}>
                  <button
                    className="fill list-row"
                    onClick={() => {
                      assistant.setArchive(id === project.sessionId ? undefined : id)
                      onClose()
                    }}
                  >
                    <span className="fill">
                      <span className="cut" title={title}>
                        {title}
                      </span>
                      <span className="cut muted">
                        {mixedModels(group) ? '多个模型 · ' : last.model && modelLabel(last) + ' · '}
                        {usageLabel(summarizeUsage(group))}
                      </span>
                    </span>
                    <span className="muted">
                      <span>
                        {id === project.sessionId && '当前 · '}
                        {group.length} 轮
                      </span>
                      {last.created && (
                        <time className="cut">{new Date(last.created).toLocaleDateString()}</time>
                      )}
                    </span>
                  </button>
                  <IconButton
                    label={'删除会话 ' + shorten(title, 40)}
                    onClick={() => setTarget({ id, title })}
                  >
                    <Trash2 />
                  </IconButton>
                </div>
              )
            })}
          </div>
          {project.messages.length > 0 && (
            <div className="row between wrap">
              <div className="chat-usage">
                项目用量（Token）<div>{usageLabel(totals)}</div>
                {totals?.partial && <span className="hint">仅统计接口已报告的部分。</span>}
              </div>
              <button className="ghost red" onClick={() => setTarget({})}>
                清空项目任务记录
              </button>
            </div>
          )}
        </>
      )}
    </Panel>
  )
}
