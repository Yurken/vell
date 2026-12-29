import { useState, lazy, Suspense } from 'react'
import {
  Clipboard,
  FileSearch,
  Archive,
  BookOpen,
  Search,
  Presentation,
  FileCheck2,
  Languages,
  NotebookPen,
  GitBranch,
  Library,
  ScrollText,
  Link2,
  FolderDown,
  ListChecks,
} from 'lucide-react'
import { Title } from '../../shared/ui'
import { type Project, type EditProject, type Prepare, type Go } from '../../shared/model'
import type { RunInput } from '../experiments/shared'
import type { CheckControls } from '../workspace/useCheckTrail'
import type { Hit } from '../workspace/shared'
import './tools.css'
const ToolPanel = lazy(() => import('./ToolPanel'))
export type ToolProps = {
  checks: CheckControls
  project: Project
  edit: EditProject
  go: Go
  prepare: Prepare
  record: (run: RunInput) => void
  pick: (hit: Hit) => void
  notify: (s: string) => void
  discover: (query: string) => void
  openBackup: () => void
  openGlobal: () => void
  openCapture: () => void
  temporary: () => void
  blocked: boolean
  newNote: (text: string) => void
}
const items = [
  ['github', 'GitHub 项目', GitBranch],
  ['venue', '刊会查询', Library],
  ['patent', '专利检索', ScrollText],
  ['links', '科研友链', Link2],
  ['translation', '学术翻译', Languages],
  ['markdown', 'Markdown 整理', NotebookPen],
  ['check', '文稿校验', FileCheck2],
  ['slides', '生成 PPT', Presentation],
  ['package', '导出研究资料', FolderDown],
  ['verify', '核对资料包', ListChecks],
] as const

export function Tools(props: ToolProps) {
  const { project: p, discover, openCapture, blocked, temporary, openGlobal, openBackup } = props
  const [mode, setMode] = useState<string | undefined>(
    props.checks.resume && !props.checks.resume.review ? 'check' : undefined,
  )
  const title = items.find(([id]) => id === mode)?.[1]
  const actions = items.map(([key, label, Icon]) => (
    <button key={key} className="list-row" onClick={() => setMode(key)}>
      <Icon />
      {label}
    </button>
  ))
  return (
    <div className="page utilities">
      <Title>工具</Title>
      <div className="tool-list">
        <h2>检索</h2>
        <button className="list-row" onClick={() => discover(p.question)}>
          <Search />
          论文检索
        </button>
        {actions.slice(0, 4)}
        <h2>写作</h2>
        {actions.slice(4, 8)}
        <h2>资料</h2>
        <button className="list-row" onClick={openCapture}>
          <Clipboard />
          快速摘录
        </button>
        <button className="list-row" disabled={blocked} onClick={temporary}>
          <FileSearch />
          临时阅读
        </button>
        <button className="list-row" onClick={openGlobal}>
          <BookOpen />
          全部文献
        </button>
        {actions.slice(8)}
        <button className="list-row" disabled={blocked} onClick={openBackup}>
          <Archive />
          备份与恢复
        </button>
      </div>
      {mode && (
        <Suspense fallback={null}>
          <ToolPanel {...props} mode={mode} setMode={setMode} title={title} />
        </Suspense>
      )}
    </div>
  )
}
