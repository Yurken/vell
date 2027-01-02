import { citationIssue } from './citationEdit'
import { useState } from 'react'
import type { EditProject, Message, PassageEdit, Project, Source } from '../../shared/model'
import { TaskPanel, Cite } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import { applyPassage, changedPart, passageStatus, previewChange, type EditMode } from './passage'

type Props = {
  project: Project
  edit: EditProject
  pick: (hit: Hit) => void
  message: Message
  passage: PassageEdit
  openSource: (source: Source) => void
  onClose: () => void
}

function Difference({ passage: p, mode, text }: { passage: PassageEdit; mode: EditMode; text: string }) {
  const original = p.baseline.slice(p.start, p.end)
  const change = changedPart(original, mode === 'append' ? original + text : text)
  const left = Array.from(p.baseline.slice(0, p.start))
  const right = Array.from(p.baseline.slice(p.end))
  const prefix = (left.length > 32 ? '…' : '') + left.slice(-32).join('') + change.prefix
  const suffix = change.suffix + right.slice(0, 32).join('') + (right.length > 32 ? '…' : '')
  return (
    <div className="stack">
      <div>
        修改前
        <p className="quote">
          {prefix}
          <del className="red">{change.removed}</del>
          {suffix}
        </p>
      </div>
      <div>
        修改后
        <p className="quote">
          {prefix}
          <ins className="good">{change.added}</ins>
          {suffix}
        </p>
      </div>
    </div>
  )
}

export function PassageReview({ project, edit, pick, message: m, passage: p, openSource, onClose }: Props) {
  const suggestion = m.proposal?.status === 'pending' ? m.proposal : undefined
  const [proposal, setProposal] = useState(!!suggestion)
  const [mode, setMode] = useState<EditMode>(p.action === '续写' ? 'append' : 'replace')
  const [texts, setTexts] = useState({ answer: m.answer, proposal: suggestion?.text ?? '' })
  const [choice, setChoice] = useState('')
  const [conflict, setConflict] = useState(false)
  const { draft, block, index, stale } = passageStatus(project, p)
  const key = proposal ? 'proposal' : 'answer'
  const text = texts[key]
  const candidate = choice === '' ? undefined : Number(choice)
  const attached = block?.source ?? (candidate !== undefined ? m.materialSources?.[candidate] : undefined)
  const disabled = stale || conflict || !text.trim() || previewChange(p, mode, text).after === p.baseline
  function locate(offset: number, length: number) {
    onClose()
    pick({
      tab: 'write',
      title: draft?.title || '文稿',
      category: '文稿',
      draftId: p.draftId,
      passage: { blockId: p.blockId, offset, length },
    })
  }
  function approve() {
    let result: ReturnType<typeof applyPassage>
    edit((current) => {
      result = applyPassage(current, {
        messageId: m.id,
        proposalId: proposal ? suggestion?.id : undefined,
        mode,
        text,
        candidate,
      })
    })
    if (!result) return setConflict(true)
    locate(result.offset, result.length)
  }
  return (
    <TaskPanel placement="wide" title={p.action + ' · 核对修改'} onClose={onClose}>
      {block && (
        <div className="row">
          <strong className="fill cut">
            {draft?.title} · 第 {index + 1} 段
          </strong>
          <button className="link" onClick={() => locate(stale ? 0 : p.start, stale ? 0 : p.end - p.start)}>
            定位段落
          </button>
        </div>
      )}
      <div className="row wrap between">
        <div className="segments">
          <button aria-pressed={mode === 'replace'} onClick={() => setMode('replace')}>
            替换选区
          </button>
          <button aria-pressed={mode === 'append'} onClick={() => setMode('append')}>
            插在选区后
          </button>
        </div>
        {suggestion && m.answer && (
          <div className="segments">
            <button aria-pressed={proposal} onClick={() => setProposal(true)}>
              文稿建议
            </button>
            <button aria-pressed={!proposal} onClick={() => setProposal(false)}>
              回复正文
            </button>
          </div>
        )}
      </div>
      <div className="scroller results stack">
        <Difference passage={p} mode={mode} text={text} />
        <label>
          待写入文字
          <textarea
            rows={4}
            className="field"
            value={text}
            onChange={(e) => setTexts({ ...texts, [key]: e.target.value })}
          />
        </label>
        {block && !block.source && !!m.materialSources?.length && (
          <label>
            引用
            <select className="field" value={choice} onChange={(e) => setChoice(e.target.value)}>
              <option value="">不附引用</option>
              {m.materialSources.map((item, i) => {
                const paper = project.papers.find((paper) => paper.id === item.paperId)
                return (
                  <option key={i} value={i} disabled={!paper || !!citationIssue(block, item)}>
                    {paper?.title ?? '缺少文献'} · 第 {item.page} 页
                  </option>
                )
              })}
            </select>
          </label>
        )}
        {block?.extraSources?.map((source, i) => (
          <Cite
            key={i}
            project={project}
            source={source}
            onOpen={(s) => {
              onClose()
              openSource(s)
            }}
          />
        ))}
        {attached && (
          <div>
            <span className="muted">{block?.source ? '保留段落出处' : '新增出处'}</span>
            <Cite
              project={project}
              source={attached}
              onOpen={(source) => {
                onClose()
                openSource(source)
              }}
            />
            {attached.quote && <p className="quote">{attached.quote}</p>}
          </div>
        )}
        {block && stale && (
          <div>
            当前段落<p className="quote">{block.text}</p>
          </div>
        )}
      </div>
      {(stale || conflict) && (
        <p className="red" role="alert">
          {block ? '段落已修改，请重新选择文字。' : '原段落已删除。'}
        </p>
      )}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button className="btn primary" disabled={disabled} onClick={approve}>
          {mode === 'replace' ? '确认替换' : '确认插入'}
        </button>
      </div>
    </TaskPanel>
  )
}
