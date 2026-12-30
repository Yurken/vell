import { locatePapers } from './paperLocations'
import { X } from 'lucide-react'
import type { Project, Workspace } from '../../shared/model'
import { IconButton } from '../../shared/ui'
import { conversationPlan } from './conversation'
import { compose, type Material } from './shared'
import type { Assistant } from './useAssistant'

type Scope = {
  project: Project
  assistant: Assistant
  settings: Workspace['settings']
}

export function ScopePreview({
  project,
  assistant: a,
  settings,
  history,
  onDemand,
  page,
  items,
  issues,
  onRemove,
  onRemovePage,
}: Scope & {
  history: boolean
  onDemand?: boolean
  page: boolean
  items: Material[]
  issues: ReadonlyMap<string, string>
  onRemove?: (item: Material) => void
  onRemovePage?: () => void
}) {
  const access = !items.length && !page && a.agent.access
  const selected = locatePapers(
    project,
    onDemand && !a.matrix ? [] : items,
    page ? { number: a.active?.page ?? 1, text: a.context, title: a.pageLabel || '选区' } : undefined,
    a.active,
  )
  const prompt = compose(a.question, selected.direct, selected.locations, settings.tools)
  const { turns: recent, stats } = conversationPlan(
    project,
    settings,
    access ? access.history : undefined,
    prompt,
    !history,
    items.reduce((sum, item) => sum + (item.imageTokens ?? 0), 0),
  )
  const hasLocations = selected.locations.length > 0
  return (
    <div className="scroller results stack">
      {access ? (
        <div className="scope-label">
          <strong>当前项目 · {project.name}</strong>
          {access.folder && <p>关联文件夹 · {access.folder.name}</p>}
          {access.focus && <p>当前文献 · 第 {access.focus.page} 页，先发送文献编号和页码。</p>}
          <p className="hint">Vell 可按需查阅项目资料，模型会收到查阅结果。</p>
        </div>
      ) : (
        !items.length && !page && <p className="muted">未附资料</p>
      )}
      {hasLocations && (
        <p className="hint">
          {settings.tools === false
            ? '仅发送文献位置。仅文本模式无法查阅原文。'
            : '先发送文献位置。下方原文为本机预览，模型查阅时才会收到对应内容。'}
        </p>
      )}
      {page && (
        <div>
          <div className="row">
            <strong className="fill cut" title={a.pageLabel}>
              {a.pageLabel}
            </strong>
            <span className="muted">{settings.tools === false ? '仅位置' : '按需读取'}</span>
            {onRemovePage && (
              <IconButton label="移除原文" onClick={onRemovePage}>
                <X />
              </IconButton>
            )}
          </div>
          <p className="quote">{a.context || '此页没有可用的文字'}</p>
        </div>
      )}
      {items.map((item) => (
        <div key={item.id}>
          <div className="row">
            <strong className="fill scope-label">{item.label}</strong>
            {onRemove && (
              <IconButton label={'移除 ' + item.label} onClick={() => onRemove(item)}>
                <X />
              </IconButton>
            )}
          </div>
          {issues.has(item.id) ? (
            <p role="alert">{issues.get(item.id)}</p>
          ) : item.image ? (
            <img className="chat-picture" src={item.image} alt={item.label} />
          ) : (
            <p className="quote">{item.text}</p>
          )}
        </div>
      ))}
      <span className="muted">
        {items.some((item) => item.image) ? '本轮输入约' : '问题与历史约'} {stats.estimated.toLocaleString()}{' '}
        / {stats.capacity.toLocaleString()} Token
        {stats.summarized > 0 && ' · 已摘要 ' + stats.summarized + ' 轮'}
      </span>
      {recent.length > 0 ? (
        <details>
          <summary>将附带的对话 · {recent.length} 轮</summary>
          {recent.map((m, i) => (
            <div key={i} className="scope-history">
              <p>{m.question}</p>
              <p className="quote">{m.answer}</p>
            </div>
          ))}
        </details>
      ) : (
        <span className="muted">不附带历史对话</span>
      )}
    </div>
  )
}
