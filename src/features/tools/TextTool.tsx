import { X } from 'lucide-react'
import { CancelEdit, Dialog, IconButton } from '../../shared/ui'
import { useTextTool, type TextProps } from './useTextTool'
import './textTool.css'

export default function TextTool(props: TextProps) {
  const { mode, close, project } = props
  const translation = mode === 'translation'
  const t = useTextTool(props)
  const grouped = new Map<string, typeof t.choices>()
  for (const choice of t.choices) {
    const group = grouped.get(choice.group) ?? []
    group.push(choice)
    grouped.set(choice.group, group)
  }
  return (
    <Dialog
      title={translation ? '学术翻译' : 'Markdown 整理'}
      onClose={close}
      draft={t.dirty ? { text: t.text } : ''}
      baseline=""
    >
      <div className="stack text-tool">
        {t.saved && !t.text && !t.target && (
          <div className="row">
            <button className="link fill" onClick={t.restore}>
              取回上次输入
            </button>
            <IconButton label="清除上次输入" onClick={t.forget}>
              <X />
            </IconButton>
          </div>
        )}
        <select
          className="field"
          aria-label="填入资料"
          value={t.value}
          onChange={(e) => t.choose(e.target.value)}
        >
          <option value="">选择笔记或段落…</option>
          {[...grouped].map(([group, choices]) => (
            <optgroup label={group} key={group}>
              {choices.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {t.target && (
          <span className="cut muted" title={t.target.location}>
            {t.target.location}
          </span>
        )}
        <textarea
          data-focus
          className="field"
          aria-label="原文"
          rows={6}
          value={t.text}
          onChange={(e) => t.change(e.target.value)}
        />
        {t.stale && <span role="alert">原资料已变更，请重新选择。</span>}
        {translation && t.dirty && t.target && (
          <span className="muted">仅翻译编辑后的文字，不关联原资料。</span>
        )}
        {!translation && t.text && (
          <>
            <pre aria-label="整理结果" className="quote">
              {t.cleaned}
            </pre>
            {t.anchors.length > 1 && (
              <select
                className="field"
                aria-label="新笔记出处"
                value={t.copyIndex}
                onChange={(e) => t.selectCopy(e.target.value)}
              >
                <option value="">请选择新笔记出处…</option>
                {t.anchors.map((s, i) => (
                  <option value={i} key={i}>
                    {i + 1} · {project.papers.find((p) => p.id === s.paperId)?.title ?? '文献'} · 第 {s.page}{' '}
                    页
                  </option>
                ))}
              </select>
            )}
          </>
        )}
        <div className="actions wrap">
          <CancelEdit />
          {translation ? (
            <button className="btn primary" disabled={t.stale || !t.text.trim()} onClick={t.translate}>
              交给 Vell
            </button>
          ) : (
            <>
              <button
                className={t.target ? 'btn' : 'btn primary'}
                disabled={!t.copyReady || !t.cleaned.trim()}
                onClick={t.saveCopy}
              >
                保存为新笔记
              </button>
              {t.target && (
                <button
                  className="btn primary"
                  disabled={t.stale || !t.cleaned.trim() || t.cleaned === t.target.baseline}
                  onClick={t.save}
                >
                  {t.target.draftId ? '更新原段落' : '更新原笔记'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {t.pending && (
        <Dialog compact title="放弃当前编辑并切换资料？" onClose={t.cancelChange}>
          <div className="actions wrap">
            <button className="btn" onClick={t.confirmChange}>
              放弃并切换
            </button>
            <button className="btn primary" data-focus onClick={t.cancelChange}>
              继续编辑
            </button>
          </div>
        </Dialog>
      )}
    </Dialog>
  )
}
