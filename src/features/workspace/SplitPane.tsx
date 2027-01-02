import { TaskArea, TaskSlot } from '../../shared/TaskArea'
import { ToolbarIcon, ToolbarText } from '../../shared/ToolbarButton'
import { dragRegion } from './useWindowChrome'
import { useState } from 'react'
import { ChevronDown, PanelRightOpen } from 'lucide-react'
import { TaskPanel } from '../../shared/ui'
import { currentDraft, blockSources, type Paper, type Project } from '../../shared/model'
import { PaperView } from './PaperView'
import { previousPosition } from './splitState'
import { SplitDivider } from './SplitDivider'
import type { useWorkflow } from './useWorkflow'
import './split.css'

type Props = { project: Project; paper: Paper; choose: (id: string) => void; close: () => void }
function SwitchPaper({ project, paper, choose, close }: Props) {
  const [term, query] = useState('')
  const [limit, more] = useState(48)
  const recent = new Map(project.recentSplits?.map((s, i) => [s.paperId, i]))
  const cited = new Set(currentDraft(project).blocks.flatMap((b) => blockSources(b).map((s) => s.paperId)))
  const rank = (f: Paper) => (f.id === paper.id ? -1 : (recent.get(f.id) ?? (cited.has(f.id) ? 20 : 21)))
  const tokens = term.trim().toLocaleLowerCase().split(/\s+/)
  const papers = project.papers
    .filter((f) => {
      const fields = [f.title, f.authors, f.year, f.venue, f.tags, f.doi, f.bibKey, f.fileName]
        .join(' ')
        .toLocaleLowerCase()
      return tokens.every((t) => fields.includes(t))
    })
    .sort((a, b) => rank(a) - rank(b))
  return (
    <TaskPanel placement="top" title="切换分屏文献" onClose={close}>
      <input
        className="field"
        type="search"
        data-focus
        aria-label="查找分屏文献"
        value={term}
        onChange={(e) => {
          query(e.target.value)
          more(48)
        }}
        placeholder="题名、作者、标签或 DOI"
      />
      <div className="scroller results">
        {papers.slice(0, limit).map((f) => {
          const position = previousPosition(project, f)
          return (
            <button
              type="button"
              key={f.id}
              className="list-row"
              aria-current={f.id === paper.id ? 'true' : undefined}
              title={f.fileName}
              onClick={() => {
                close()
                choose(f.id)
              }}
            >
              <span className="cut fill">{f.title}</span>
              <span className="muted">
                {f.id === paper.id ? '当前 · ' : cited.has(f.id) ? '已引用 · ' : ''}第 {position.page} 页
              </span>
            </button>
          )
        })}
        {papers.length === 0 && <span className="muted">未找到文献</span>}
        {papers.length > limit && (
          <button className="ghost" onClick={() => more(limit + 48)}>
            显示更多
          </button>
        )}
      </div>
    </TaskPanel>
  )
}

export function SplitPane({ workflow, paper }: { workflow: ReturnType<typeof useWorkflow>; paper: Paper }) {
  const { nav, prepare, project, edit, research, onClip, onQuote, layout } = workflow
  const [choosing, show] = useState(false)
  return (
    <section className="split-paper" aria-label="分屏文献">
      <SplitDivider preferred={project.splitPercent ?? 50} sidebar={layout.sidebar} edit={edit} />
      <div className="row split-head" {...dragRegion}>
        <ToolbarText
          aria-label="切换分屏文献"
          className="ghost"
          title={paper.title}
          onClick={() => show(true)}
        >
          <span className="cut">{paper.title}</span>
          <ChevronDown />
        </ToolbarText>
        <div className="fill" {...dragRegion} />
        <ToolbarIcon label="在主区域阅读" onClick={nav.openFull}>
          <PanelRightOpen />
        </ToolbarIcon>
      </div>
      <TaskArea>
        <TaskSlot />
        <PaperView
          figureModel={workflow.figureModel}
          translationModel={workflow.translationModel}
          studyRunner={workflow.assistant.studyRunner}
          pick={nav.pick}
          studyId={nav.study?.paperId === paper.id ? nav.study.id : undefined}
          studyPage={nav.study?.paperId === paper.id ? nav.study.page : undefined}
          consumedStudy={nav.consumedStudy}
          prepare={prepare}
          key={paper.id}
          project={project}
          edit={edit}
          paper={paper}
          split
          onMore={research.setSelected}
          onAsk={(s) =>
            prepare({
              prompt: '解释这段原文，并说明适用条件。',
              materials: [{ label: paper.title + ' · 第 ' + s.page + ' 页', text: s.quote, source: s }],
            })
          }
          onClip={onClip}
          onUses={workflow.openUses}
          onInsert={onQuote}
          onBack={nav.toggleSplit}
        />
        {choosing && (
          <SwitchPaper project={project} paper={paper} choose={nav.chooseSplit} close={() => show(false)} />
        )}
      </TaskArea>
    </section>
  )
}
