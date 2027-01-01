import { locatePapers } from './paperLocations'
import { X } from 'lucide-react'
import type { Project, Workspace } from '../../shared/model'
import { IconButton } from '../../shared/ui'
import { memoryContext } from './memories'
import { moduleOnly, scopeName } from './memoryScope'
import { conversationPlan, contextWindow } from './conversation'
import { compose, type Material } from './shared'
import { chatPrompt, type ChatImage } from './useImagePaste'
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
  items,
  issues,
  onRemove,
}: Scope & {
  history: boolean
  onDemand?: boolean
  items: Material[]
  issues: ReadonlyMap<string, string>
  onRemove?: (item: Material) => void
}) {
  if (a.memory && !items.length) {
    return <p className="hint">当前是本地记忆指令，保存时不会调用模型。</p>
  }
  const access = history && !items.length && !project.assistantDraftOnly && a.agent.preview
  const question = chatPrompt(
    a.prompt,
    items.filter((m): m is Material & ChatImage => !!m.image),
  )
  const selected = locatePapers(project, onDemand && !a.matrix ? [] : items)
  const prompt = compose(question, selected.direct, selected.locations, settings.tools)
  const recall = access ? memoryContext(project, question, prompt, contextWindow(settings)) : undefined
  const { turns: recent, stats } = conversationPlan(
    project,
    settings,
    access ? access.history : undefined,
    prompt + (recall?.suffix ?? ''),
    !history,
    items.reduce((sum, item) => sum + (item.imageTokens ?? 0), 0),
  )
  const hasLocations = selected.locations.length > 0
  return (
    <div className="scroller results stack">
      {access ? (
        <div className="scope-label">
          <strong>当前项目 · {project.name}</strong>
          {!!recall?.selected.length && (
            <details>
              <summary>本轮长期记忆 · {recall.selected.length}</summary>
              {recall.selected.map((m) => (
                <div key={m.id}>
                  {moduleOnly(m) && <span className="muted">{scopeName(m.scope)}</span>}
                  <p className="memory-content">{m.text}</p>
                </div>
              ))}
            </details>
          )}
          {!!recall?.conflicts && (
            <p className="hint">数值不一致，已跳过 {recall.conflicts} 条记忆。核对后可在「项目记忆」中手动勾选。</p>
          )}
          {!!recall?.skipped && <p className="hint">上下文容量有限，已跳过 {recall.skipped} 条记忆。</p>}
          {access.folder && <p>关联文件夹 · {access.folder.name}</p>}
          {access.focus && <p>当前文献 · 第 {access.focus.page} 页。Vell 会按需打开文件。</p>}
          <p className="hint">Vell 可按需查阅项目资料，模型会收到查阅结果。</p>
        </div>
      ) : (
        !items.length && (
          <p className="muted">
            {project.assistantDraftOnly ? '仅发送任务说明，请重新选择需要的资料。' : '未附资料'}
          </p>
        )
      )}
      {!!selected.direct.some((m) => !m.image) && (
        <p className="hint">下方资料仅在本机预览。Vell 按编号调用工具时，模型才能读取对应内容。</p>
      )}
      {items.some((item) => item.memoryId) && (
        <p className="hint">勾选的记忆仅供本轮参考，不作为研究依据。</p>
      )}
      {hasLocations && (
        <p className="hint">
          {settings.tools === false
            ? '已关闭 Vell 工具，请在模型设置中启用。'
            : '下方原文仅供本机预览，Vell 会按授权位置读取。'}
        </p>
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
        {recall?.selected.length || items.some((item) => item.image) ? '本轮输入约' : '问题与历史约'}{' '}
        {stats.estimated.toLocaleString()} / {stats.capacity.toLocaleString()} Token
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
        <span className="muted">不附带历史会话</span>
      )}
    </div>
  )
}
