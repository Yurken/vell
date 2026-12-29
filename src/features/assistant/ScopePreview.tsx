import { useState } from 'react'
import { X } from 'lucide-react'
import type { Project, Workspace } from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { materialIssues, recentMessages, type Material } from './shared'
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
  page,
  items,
  issues,
  onRemove,
  onRemovePage,
  question,
}: Scope & {
  history: boolean
  page: boolean
  items: Material[]
  issues: ReadonlyMap<string, string>
  onRemove?: (item: Material) => void
  onRemovePage?: () => void
  question?: string
}) {
  const recent = history ? recentMessages(project) : []
  return (
    <div className="scroller results stack">
      {question && (
        <div>
          <strong>问题</strong>
          <p className="quote">{question}</p>
        </div>
      )}
      {!items.length && !page && !question && <p className="muted">未附资料</p>}
      {page && (
        <div>
          <div className="row">
            <strong className="fill cut" title={a.pageLabel}>
              {a.pageLabel}
            </strong>
            <span className="muted">{settings.tools === false ? '直接发送选区' : '按需读取'}</span>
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
        history={!onDemand && !a.isolated && project.assistantHistory !== false}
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
