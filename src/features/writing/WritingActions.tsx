import { useState } from 'react'
import { FilePlus2 } from 'lucide-react'
import {
  currentDraft,
  newBlock,
  newDraft,
  type Project,
  type EditProject,
  type Prepare,
  type Draft,
} from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { MetadataDialog } from '../library/LibraryDialogs'
import { references } from './shared'

const templates = {
  研究论文: ['摘要', '引言', '研究方法', '实验结果', '讨论', '结论'],
  文献综述: ['研究问题', '检索与筛选', '主要发现', '分歧与局限', '研究展望'],
  实验报告: ['实验目的', '实验配置', '实验结果', '误差分析', '结论'],
}
const prompts = {
  润色: '润色这段论文文字。保留术语、数据、引用及不确定性，只输出修改后的正文。',
  续写: '沿用这段文字的论证和术语，续写下一段。缺乏证据之处标注待核实，不补写数据或文献。',
  翻译: '在中文和英文之间翻译所选文字。保留符号、数值和引用，只输出译文。',
}
type Props = {
  project: Project
  edit: EditProject
  prepare: Prepare
  onClose: () => void
  show: (draft: Draft, blockId?: string) => void
}
export function WritingActions({ project, edit, prepare, onClose, show }: Props) {
  const d = currentDraft(project)
  const [id, setId] = useState('')
  const [tab, setTab] = useState<'大纲' | '便签' | '书目' | '模板'>('大纲')
  const p = project.papers.find((f) => f.id === id)
  const target = d.blocks.find((b) => b.id === d.cursor?.blockId) ?? d.blocks[0]
  const [excerpt] = useState(() => {
    const t = document.getElementById(target.id)?.querySelector('textarea')
    return t?.value.slice(t.selectionStart, t.selectionEnd) || ''
  })
  const refs = references(project, d)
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
      <div className="segments">
        {(['大纲', '便签', '书目', '模板'] as const).map((name) => (
          <button aria-pressed={tab === name} key={name} onClick={() => setTab(name)}>
            {name}
          </button>
        ))}
      </div>
      {tab === '大纲' && (
        <>
          {d.blocks
            .filter((b) => b.section)
            .map((b) => (
              <button key={b.id} className="list-row" onClick={() => show(d, b.id)}>
                {b.text || '未命名章节'}
              </button>
            ))}
          {!d.blocks.some((b) => b.section) && <div className="muted">暂无章节</div>}
          <strong>{excerpt ? '所选文字' : '当前段落'}</strong>
          <p className="quote">{(excerpt || target.text).slice(0, 240) || '空白段落'}</p>
          <div className="row">
            {Object.entries(prompts).map(([name, prompt]) => (
              <button
                className="btn"
                key={name}
                disabled={!target.text.trim()}
                onClick={() => {
                  prepare({
                    prompt,
                    materials: [
                      {
                        label:
                          d.title + (excerpt ? ' · 选区' : ' · 第 ' + (d.blocks.indexOf(target) + 1) + ' 段'),
                        text: excerpt || target.text,
                        source: target.source,
                      },
                    ],
                  })
                  onClose()
                }}
              >
                {name}
              </button>
            ))}
          </div>
        </>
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
          {!refs.length && <div className="muted">正文还没有引用文献</div>}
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
              ) : (
                <button className="btn" onClick={() => setId(f.id)}>
                  编辑书目
                </button>
              )}
            </div>
          ))}
          {!!d.frozenPapers?.length && (
            <button
              className="btn"
              onClick={() =>
                edit((pr) => {
                  delete currentDraft(pr).frozenPapers
                })
              }
            >
              改用文献库最新书目
            </button>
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
