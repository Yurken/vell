import { ToolbarIcon } from '../../shared/ToolbarButton'
import { useState } from 'react'
import { ArrowUpRight, FileText, FilePenLine, NotebookPen, Pencil, Plus, Import } from 'lucide-react'
import { Continuation, type ContinueProps } from './ResumeList'
import { type Go, type EditProject } from '../../shared/model'
import { due } from '../research/shared'
import { Dialog, Title } from '../../shared/ui'

export function Home({
  project: p,
  edit,
  resume,
  pick,
  go,
  choose,
  newNote,
  onCreate,
  onExample,
}: ContinueProps & {
  edit: EditProject
  go: Go
  newNote: () => void
  onCreate: () => void
  onExample: () => void
}) {
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(p.name)
  const empty =
    !p.papers.length &&
    !p.removedPapers?.length &&
    !p.plans?.length &&
    !p.candidates?.length &&
    !p.question &&
    !p.notes.length &&
    !p.runs.length &&
    !p.submissions.length &&
    p.drafts.length === 1 &&
    !p.drafts[0].blocks[0]?.text &&
    p.drafts[0].blocks.length === 1
  return (
    <div className="page home">
      <Title
        actions={
          <ToolbarIcon label="重命名项目" onClick={() => setRenaming(true)}>
            <Pencil />
          </ToolbarIcon>
        }
      >
        {p.name}
      </Title>
      {empty ? (
        <div className="start-list">
          <button className="list-row" onClick={choose}>
            <Import />
            导入 PDF
            <span className="fill" />
            <span className="muted">或拖放至窗口</span>
          </button>
          <button className="list-row" onClick={() => go('write')}>
            <FilePenLine />
            开始写作
            <span className="fill" />
            <ArrowUpRight />
          </button>
          <button className="list-row" onClick={newNote}>
            <NotebookPen />
            新建笔记
            <span className="fill" />
            <ArrowUpRight />
          </button>
          <button className="list-row" onClick={onCreate}>
            <Plus />
            新建项目
            <span className="fill" />
            <ArrowUpRight />
          </button>
          <button className="link example" onClick={onExample}>
            <FileText />
            打开示例文献《Vell 科研工作区调研与产品规划》
          </button>
        </div>
      ) : (
        <>
          {!p.papers.length && !!p.removedPapers?.length && (
            <button className="list-row" onClick={() => go('papers')}>
              已移除 {p.removedPapers.length} 篇文献 <span className="fill" />
              <ArrowUpRight />
            </button>
          )}
          {!!due(p).length && (
            <>
              <h2>近期截止</h2>
              {due(p)
                .slice(0, 4)
                .map((x) => (
                  <button
                    key={x.planId || x.submissionId}
                    className="list-row"
                    onClick={() => {
                      edit((d) => {
                        if (x.planId) d.planId = x.planId
                        else d.review = { submissionId: x.submissionId }
                      })
                      go(x.planId ? 'plan' : 'submission')
                    }}
                  >
                    <time>{x.date}</time>
                    <span className="cut">{x.text}</span>
                  </button>
                ))}
            </>
          )}
          <div className="row">
            <h2 className="fill">研究问题</h2>
            <button className="link" onClick={() => go('plan')}>
              查看计划
            </button>
          </div>
          <textarea
            aria-label="研究问题"
            className="field"
            placeholder="记录要验证的问题…"
            value={p.question}
            rows={3}
            onChange={(e) =>
              edit((d) => {
                d.question = e.target.value
              })
            }
          />
          <Continuation
            project={p}
            choose={choose}
            resume={resume}
            pick={pick}
            activity={() =>
              resume({
                tab: 'evidence',
                evidenceFilter: undefined,
                evidenceQuery: '',
                evidenceView: 'time',
                offset: 0,
              })
            }
          />
        </>
      )}
      {renaming && (
        <Dialog title="重命名项目" onClose={() => setRenaming(false)}>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim()) {
                edit((x) => {
                  x.name = name.trim()
                })
                setRenaming(false)
              }
            }}
          >
            <input
              className="field fill"
              data-focus
              maxLength={90}
              value={name}
              aria-label="新名称"
              onChange={(e) => setName(e.target.value)}
            />
            <button className="btn primary" disabled={!name.trim()}>
              保存
            </button>
          </form>
        </Dialog>
      )}
    </div>
  )
}
