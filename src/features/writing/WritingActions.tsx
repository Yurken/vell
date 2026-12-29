import { useState } from 'react'
import type { DraftEditing } from './useDraftEditing'
import { IconButton } from '../../shared/ui'
import { ArrowUp, ArrowDown, FilePlus2 } from 'lucide-react'
import {
  currentDraft,
  newBlock,
  newDraft,
  type Project,
  type EditProject,
  type Prepare,
  type Source,
  type Draft,
} from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { MetadataDialog } from '../library/LibraryDialogs'
import { references } from './shared'
import { VersionUpdates } from './VersionUpdates'
import { runIds } from './versionEvidence'
import { CitationReview } from './CitationReview'
import type { NumericSpan } from './citationNumbers'
import { PassageControls } from './PassageControls'
import { validSelection, type PassageRange } from './passage'

const templates = {
  研究论文: ['摘要', '引言', '研究方法', '实验结果', '讨论', '结论'],
  文献综述: ['研究问题', '检索与筛选', '主要发现', '分歧与局限', '研究展望'],
  实验报告: ['实验目的', '实验配置', '实验结果', '误差分析', '结论'],
}

type Props = {
  act: DraftEditing['act']
  project: Project
  edit: EditProject
  prepare: Prepare
  selection?: PassageRange
  openSource?: (source: Source) => void
  onClose: () => void
  show: (draft: Draft, blockId?: string, span?: NumericSpan) => void
}
export function WritingActions({ act, project, edit, prepare, selection, onClose, show, openSource }: Props) {
  const d = currentDraft(project)
  const [id, setId] = useState('')
  const [updating, update] = useState(false)
  const locate = openSource
    ? (s: Source) => {
        onClose()
        openSource(s)
      }
    : undefined
  const [tab, setTab] = useState<'大纲' | '便签' | '书目' | '核对引用' | '模板'>('大纲')
  const p = project.papers.find((f) => f.id === id)
  const target = d.blocks.find((b) => b.id === d.cursor?.blockId) ?? d.blocks[0]
  const [excerpt] = useState(() => {
    const saved = validSelection(selection, target)
    if (saved) return saved
    const field = document.getElementById(target.id)?.querySelector('textarea')
    if (field && field.value === target.text)
      return validSelection(
        { blockId: target.id, start: field.selectionStart, end: field.selectionEnd, baseline: target.text },
        target,
      )
  })
  const sections = d.blocks.filter((b) => b.section)
  const refs = references(project, d)
  const frozenRuns = new Set(d.frozenRuns?.map((r) => r.id))
  const pinnedRuns = !!frozenRuns.size && d.blocks.some((b) => runIds(b).some((id) => frozenRuns.has(id)))
  if (p)
    return (
      <MetadataDialog
        paper={p}
        onClose={() => setId('')}
        save={(value) => {
          edit((pr) => {
            const f = pr.papers.find((item) => item.id === id)
            if (f) Object.assign(f, value)
          })
          setId('')
        }}
      />
    )
  return (
    <Dialog title="写作工具" onClose={onClose}>
      <div className="segments wrap">
        {(['大纲', '便签', '书目', '核对引用', '模板'] as const).map((name) => (
          <button aria-pressed={tab === name} key={name} onClick={() => setTab(name)}>
            {name}
          </button>
        ))}
      </div>
      {tab === '大纲' && (
        <>
          {sections.map((b, i) => (
            <div className="row" key={b.id}>
              <button className="list-row fill" onClick={() => show(d, b.id)}>
                {b.text || '未命名章节'}
              </button>
              {sections.length > 1 && (
                <>
                  <IconButton label="上移整章" disabled={i === 0} onClick={() => act(b.id, 'sectionUp')}>
                    <ArrowUp />
                  </IconButton>
                  <IconButton
                    label="下移整章"
                    disabled={i === sections.length - 1}
                    onClick={() => act(b.id, 'sectionDown')}
                  >
                    <ArrowDown />
                  </IconButton>
                </>
              )}
            </div>
          ))}
          {!d.blocks.some((b) => b.section) && <div className="muted">暂无章节</div>}
          <PassageControls draft={d} block={target} selection={excerpt} prepare={prepare} onClose={onClose} />
        </>
      )}
      {tab === '核对引用' && (
        <CitationReview
          project={project}
          edit={edit}
          jump={(id, span) => show(d, id, span)}
          prepare={(input) => {
            onClose()
            prepare(input)
          }}
          locate={locate}
        />
      )}
      {tab === '便签' && (
        <textarea
          className="field"
          aria-label="文稿便签"
          rows={9}
          placeholder="仅保存在文稿中，导出时不包含"
          value={d.memo ?? ''}
          onChange={(e) =>
            edit((pr) => {
              currentDraft(pr).memo = e.target.value
            })
          }
        />
      )}
      {tab === '书目' && (
        <>
          {!refs.length && !pinnedRuns && <div className="muted">正文还没有引用文献</div>}
          {refs.map((f, i) => (
            <div className="list-row" key={f.id}>
              <span className="fill cut">
                [{i + 1}] {f.title}
                <br />
                <span className="muted">
                  {[f.authors || '作者待补', f.year || '年份待补', f.doi].filter(Boolean).join(' · ')}
                </span>
              </span>
              {d.frozenPapers?.some((r) => r.id === f.id) ? (
                <span className="muted">版本书目</span>
              ) : f.url ? (
                <span className="muted">网页</span>
              ) : !project.papers.some((p) => p.id === f.id) ? (
                <span className="muted">原文不可用</span>
              ) : (
                <button className="btn" onClick={() => setId(f.id)}>
                  编辑书目
                </button>
              )}
            </div>
          ))}
          {(pinnedRuns || refs.some((f) => !f.url && d.frozenPapers?.some((x) => x.id === f.id))) && (
            <button className="btn" onClick={() => update(true)}>
              更新版本依据
            </button>
          )}
          {updating && (
            <VersionUpdates
              project={project}
              edit={edit}
              close={() => update(false)}
              done={onClose}
              open={locate}
            />
          )}
        </>
      )}
      {tab === '模板' &&
        Object.entries(templates).map(([title, sections]) => (
          <button
            className="list-row"
            key={title}
            onClick={() => {
              const next = newDraft(title)
              next.blocks = sections.flatMap((section) => [newBlock(section, true), newBlock()])
              edit((pr) => {
                pr.drafts.unshift(next)
                pr.draftId = next.id
              })
              show(next, next.blocks[1].id)
            }}
          >
            <FilePlus2 />
            新建{title}
          </button>
        ))}
    </Dialog>
  )
}
