import { locatePapers } from './paperLocations'
import { useState } from 'react'
import { X } from 'lucide-react'
import type { Project, Workspace } from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { conversationPlan } from './conversation'
import { materialIssues, compose, type Material } from './shared'
import { modelLabel } from './profiles'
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
  question,
}: Scope & {
  history: boolean
  onDemand?: boolean
  page: boolean
  items: Material[]
  issues: ReadonlyMap<string, string>
  onRemove?: (item: Material) => void
  onRemovePage?: () => void
  question?: string
}) {
  const access = !items.length && !page && a.agent.access
  const selected = locatePapers(
    project,
    onDemand && !a.matrix ? [] : items,
    page ? { number: a.active?.page ?? 1, text: a.context, title: a.pageLabel || '选区' } : undefined,
    a.active,
  )
  const prompt = compose(question ?? a.prompt.trim(), selected.direct, selected.locations, settings.tools)
  const { turns: recent, stats } = conversationPlan(
    project,
    settings,
    access ? access.history : undefined,
    prompt,
    !history,
  )
  const hasLocations = selected.locations.length > 0
  return (
    <div className="scroller results stack">
      {question && (
        <div>
          <strong>问题</strong>
          <p className="quote">{question}</p>
        </div>
      )}
      {access ? (
        <div className="scope-label">
          <strong>当前项目 · {project.name}</strong>
          {access.folder && <p>关联文件夹 · {access.folder.name}</p>}
          {access.focus && <p>当前文献 · 第 {access.focus.page} 页，先发送文献编号和页码。</p>}
          <p className="muted">Vell 可按需查阅项目资料，模型会收到查阅结果。</p>
        </div>
      ) : (
        !items.length && !page && !question && <p className="muted">未附资料</p>
      )}
      {hasLocations && (
        <p className="muted">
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
          ) : (
            <p className="quote">{item.text}</p>
          )}
        </div>
      ))}
      <span className="muted">
        问题与历史约 {stats.estimated.toLocaleString()} / {stats.capacity.toLocaleString()} Token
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

export function SendPreview({ project, assistant: a, settings, onClose }: Scope & { onClose: () => void }) {
  const [optIn, select] = useState(false)
  const onDemand = a.canQuery && optIn
  const attached = a.include || a.materials.length > 0
  const issues = materialIssues(project, a.materials)
  return (
    <Dialog title="发送预览" onClose={onClose}>
      <div className="scope-label">
        <strong>{modelLabel(settings) || '尚未选择模型'}</strong>
        {settings.baseUrl && (
          <div className="muted">{settings.provider === 'codex' ? '远程模型' : settings.baseUrl}</div>
        )}
      </div>
      {a.canQuery && (
        <label className="row">
          <input type="checkbox" checked={onDemand} onChange={(e) => select(e.target.checked)} />
          {a.matrix ? '允许模型逐条提出对比建议' : '仅按需读取勾选的文献页与实验'}
        </label>
      )}
      {onDemand && !a.matrix && (
        <span className="muted">按需向模型发送检索命中的片段、指定页或所选实验摘要。</span>
      )}
      <ScopePreview
        project={project}
        assistant={a}
        settings={settings}
        question={a.prompt.trim()}
        page={a.include}
        history={!onDemand && !a.isolated}
        onDemand={onDemand}
        items={a.materials}
        issues={issues}
      />
      {attached && <p className="muted">资料仅用于本次请求。本轮问答不会随历史对话再次发送。</p>}
      <div className="actions">
        <button className="btn" data-focus onClick={onClose}>
          取消发送
        </button>
        <button
          className="btn primary"
          disabled={!!issues.size || !a.prompt.trim() || !!a.running || (a.include && !a.context.trim())}
          onClick={() => {
            onClose()
            void a.send(onDemand)
          }}
        >
          确认发送
        </button>
      </div>
    </Dialog>
  )
}
