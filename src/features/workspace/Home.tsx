import { useState } from 'react'
import {
  ArrowUpRight,
  FileText,
  FilePenLine,
  NotebookPen,
  FlaskConical,
  Pencil,
  Plus,
  Import,
} from 'lucide-react'
import { paperTab, type Project, type Go, type EditProject } from '../../shared/model'
import { due } from '../research/shared'
import { Dialog, IconButton, Title } from '../../shared/ui'

export function Home({
  project: p,
  edit,
  go,
  choose,
  newNote,
  onCreate,
  onExample,
}: {
  project: Project
  edit: EditProject
  go: Go
  choose: () => void
  newNote: () => void
  onCreate: () => void
  onExample: () => void
}) {
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(p.name)
  const empty =
    !p.papers.length &&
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
          <IconButton label="重命名项目" onClick={() => setRenaming(true)}>
            <Pencil />
          </IconButton>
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
          <div className="row home-title">
            <h2 className="fill">继续工作</h2>
            <button
              className="ghost"
              onClick={() => {
                edit((x) => {
                  x.evidenceFilter = undefined
                  x.evidenceQuery = ''
                  x.evidenceTimeline = true
                  x.evidenceMap = false
                })
                go('evidence')
              }}
            >
              最近活动
            </button>
            <button className="btn" onClick={choose}>
              <Plus />
              导入 PDF
            </button>
          </div>
          {p.drafts.map((d) => (
            <button
              key={d.id}
              className="list-row"
              onClick={() => {
                edit((x) => {
                  x.draftId = d.id
                })
                go('write')
              }}
            >
              <FilePenLine />
              <span className="cut fill">{d.title}</span>
              <span className="muted">文稿</span>
            </button>
          ))}
          {p.papers.slice(0, 5).map((f) => (
            <button key={f.id} className="list-row" onClick={() => go(paperTab(f.id))}>
              <FileText />
              <span className="cut fill">{f.title}</span>
              <span className="muted">第 {f.page} 页</span>
            </button>
          ))}
          {!!p.notes.length && (
            <button className="list-row" onClick={() => go('notes')}>
              <NotebookPen />
              项目笔记
              <span className="fill" />
              {p.notes.length} 条
            </button>
          )}
          {!!p.runs.length && (
            <button className="list-row" onClick={() => go('experiments')}>
              <FlaskConical />
              实验记录
              <span className="fill" />
              {p.runs.length} 项
            </button>
          )}
          {p.submissions.map((s) => (
            <button
              key={s.id}
              className="list-row"
              onClick={() => {
                edit((x) => {
                  x.review = { submissionId: s.id }
                })
                go('submission')
              }}
            >
              <span className="cut fill">{s.venue}</span>
              {s.status} · 待回复 {s.comments.filter((c) => !c.resolved).length} 条
            </button>
          ))}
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
