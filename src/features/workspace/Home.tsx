import { isTauri } from '@tauri-apps/api/core'
import { openProjectFolder } from './projectFolder'
import { workspaceStore } from './useWorkspace'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { useId, useState } from 'react'
import {
  FolderOpen,
  ArrowUpRight,
  FileText,
  FilePenLine,
  NotebookPen,
  Pencil,
  Plus,
  Import,
  History,
} from 'lucide-react'
import { Continuation, type ContinueProps } from './ResumeList'
import type { Go } from '../../shared/model'
import { Plan, type PlanProps } from '../research/Plan'
import { Timeline, type Journey } from '../research/ActivityTimeline'
import { useProjectTimeline } from '../research/useProjectTimeline'
import { agenda } from '../research/agenda'
import './home.css'
import { Title } from '../../shared/ui'

type HomeProps = ContinueProps &
  PlanProps & {
    go: Go
    journey: Journey
    newNote: () => void
    onCreate: () => void
    onExample: () => void
    notify: (text: string) => void
  }

export function Home(props: HomeProps) {
  const { project: p, edit, resume, pick, go, choose, newNote, onCreate, onExample } = props
  const rows = useProjectTimeline(p)
  const deadlines = agenda(p).slice(0, 4)
  const [opening, setOpening] = useState(false)
  async function revealFolder() {
    setOpening(true)
    try {
      const result = await openProjectFolder(workspaceStore, p.id)
      props.notify(result.message)
    } catch (e) {
      props.notify(typeof e === 'string' ? e : e instanceof Error ? e.message : '无法打开项目目录。')
    } finally {
      setOpening(false)
    }
  }
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(p.name)
  const renameId = useId()
  function finishRename() {
    setRenaming(false)
    requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        document.getElementById(renameId)?.focus({ preventScroll: true })
    })
  }
  const empty =
    !p.papers.length &&
    !p.removedPapers?.length &&
    !p.plans?.length &&
    !p.candidates?.length &&
    !p.plots?.length &&
    !p.mindMaps?.length &&
    !rows.length &&
    !p.notes.length &&
    !p.runs.length &&
    !p.submissions.length &&
    p.drafts.length === 1 &&
    !p.drafts[0].blocks[0]?.text &&
    p.drafts[0].blocks.length === 1
  return (
    <div className="page home">
      {renaming ? (
        <form
          className="pagehead row"
          aria-label="重命名项目"
          onSubmit={(e) => {
            e.preventDefault()
            if (!name.trim()) return
            edit((x) => {
              x.name = name.trim()
            })
            finishRename()
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
            e.preventDefault()
            e.stopPropagation()
            finishRename()
          }}
        >
          <input
            autoFocus
            className="field fill"
            maxLength={90}
            value={name}
            aria-label="新名称"
            onFocus={(e) => e.target.select()}
            onChange={(e) => setName(e.target.value)}
          />
          <button className="btn" type="button" onClick={finishRename}>
            取消
          </button>
          <button className="btn primary" disabled={!name.trim()}>
            保存
          </button>
        </form>
      ) : (
        <Title
          actions={
            <>
              {isTauri() && (
                <ToolbarIcon
                  label="打开项目目录"
                  title="打开项目目录"
                  disabled={opening}
                  aria-busy={opening}
                  onClick={() => void revealFolder()}
                >
                  <FolderOpen />
                </ToolbarIcon>
              )}
              <ToolbarIcon
                id={renameId}
                label="重命名项目"
                onClick={() => {
                  setName(p.name)
                  setRenaming(true)
                }}
              >
                <Pencil />
              </ToolbarIcon>
            </>
          }
        >
          {p.name}
        </Title>
      )}
      <Plan {...props} />
      {empty && (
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
      )}
      <div className="home-activity">
        <section aria-label="研究历程" className="home-journey">
          <div className="row home-section-head">
            <h2 className="fill">研究历程</h2>
            {rows.length > 0 && (
              <ToolbarIcon
                label="最近活动"
                title="查看完整时间线"
                onClick={() =>
                  resume({
                    tab: 'evidence',
                    evidenceFilter: undefined,
                    evidenceQuery: '',
                    evidenceView: 'time',
                    offset: 0,
                  })
                }
              >
                <History />
              </ToolbarIcon>
            )}
          </div>
          <Timeline
            project={p}
            rows={rows}
            edit={edit}
            pick={pick}
            openSource={props.openSource}
            overview={props.journey}
          />
        </section>
        {!empty && (
          <div className="home-next">
            {!p.papers.length && !!p.removedPapers?.length && (
              <button className="list-row" onClick={() => go('papers')}>
                已移除 {p.removedPapers.length} 篇文献 <span className="fill" />
                <ArrowUpRight />
              </button>
            )}
            {deadlines.length > 0 && (
              <section aria-label="近期截止" className="home-deadlines">
                <h2>近期截止</h2>
                {deadlines.map(({ key, hit, date, days }) => (
                  <button key={key} className="list-row" onClick={() => pick(hit)}>
                    <time className={days < 0 ? 'red' : 'muted'} dateTime={date}>
                      {date}
                    </time>
                    <span className="cut">{hit.title}</span>
                  </button>
                ))}
              </section>
            )}
            <Continuation project={p} choose={choose} resume={resume} pick={pick} />
          </div>
        )}
      </div>
    </div>
  )
}
