import { useChatDrop } from './useChatDrop'
import type { ChatDrop } from '../imports/useDrops'
import { ArrowUp, BookOpen, Eye, NotebookTabs, Paperclip, Square, X } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { IconButton } from '../../shared/ui'
import { QuestionTransfer } from './QuestionHandoff'
import {
  paperAt,
  type Project,
  type EditProject,
  type Workspace,
  type EditWorkspace,
} from '../../shared/model'
import type { Assistant } from './useAssistant'
import { useSelectionRevocation } from '../../shared/useSelectionRevocation'
import { duplicateRunNames } from '../experiments/runNames'
import { useSkills } from './useSkills'
import { SendPreview } from './ScopePreview'
import { modelLabel, modelDestination } from './profiles'
import { localEndpoint, recentMessages } from './shared'

const Materials = lazy(() => import('./Materials').then((m) => ({ default: m.Materials })))
const Templates = lazy(() => import('./Templates').then((m) => ({ default: m.Templates })))

type Props = {
  drop: ChatDrop
  workspace: Workspace
  update: EditWorkspace
  project: Project
  edit: EditProject
  settings: Workspace['settings']
  configure: () => void
  assistant: Assistant
}

export function Composer({
  drop,
  project,
  edit,
  settings,
  configure,
  assistant: a,
  workspace,
  update,
}: Props) {
  const paper = paperAt(project)
  const [dialog, setDialog] = useState<'materials' | 'send'>()
  const skills = useSkills(project, workspace, a)
  const files = useChatDrop(drop, a, () => setDialog('materials'))
  const close = () => {
    setDialog(undefined)
    files.clear()
  }
  const externalSelection = a.materials.some((m) => m.captureOrigin === 'external')
  useSelectionRevocation(() => {
    if (externalSelection) close()
  })
  const attachHistory = !a.isolated && project.assistantHistory !== false
  const rounds = attachHistory ? recentMessages(project).length : 0
  const runNames = a.materials.some((item) => item.searchOrigin && item.runId)
    ? duplicateRunNames(project.runs)
    : undefined
  const remote = !!settings.baseUrl && !localEndpoint(settings.baseUrl)
  function submit() {
    if (files.reading || !a.prompt.trim() || a.running || skills.promptAgain()) return
    if (
      externalSelection ||
      a.hasComparison ||
      (a.canQuery && a.materials.some((item) => item.external)) ||
      a.materials.some((item) => item.memoryId || item.external) ||
      (remote && (a.include || a.materials.length))
    )
      setDialog('send')
    else void a.send()
  }

  return (
    <div className="composer" aria-busy={files.reading}>
      {(drop.over || files.reading) && (
        <div role="status" className="chat-drop">
          <Paperclip />
          {files.reading ? '正在读取文件…' : '松开以添加到本次对话'}
        </div>
      )}
      <QuestionTransfer transfer={a.transfer} />
      {a.active && (
        <div className="row selected-quote">
          <div className="cut fill" title={a.active.quote}>
            {a.active.quote}
          </div>
          <IconButton label="取消选区" onClick={a.clearSelection}>
            <X />
          </IconButton>
        </div>
      )}
      {paper && (settings.tools !== false || a.active) && (
        <label className="row scope">
          <input type="checkbox" checked={a.include} onChange={(e) => a.setInclude(e.target.checked)} />
          <BookOpen />
          {a.active ? '仅选区' : '当前文献 · 第 ' + paper.page + ' 页'}
        </label>
      )}
      {a.materials.length > 0 && (
        <div className="scroller assistant-files">
          {a.materials.map((item) => (
            <div className="row selected-quote" key={item.id}>
              <button className="fill" title={item.text} onClick={() => setDialog('materials')}>
                <span className="cut">
                  {item.searchOrigin && item.runId && runNames?.has(item.runId)
                    ? '实验 · ' + runNames.get(item.runId)
                    : item.label}
                </span>
              </button>
              <IconButton
                label={'移除 ' + item.label}
                onClick={() => a.setMaterials(a.materials.filter((s) => s.id !== item.id))}
              >
                <X />
              </IconButton>
            </div>
          ))}
        </div>
      )}
      {a.hasStudyPages && !a.study && <span className="muted">研读范围或问题已变更，将按普通问答发送。</span>}
      {a.hasComparison && !a.matrix && <span className="muted">资料或问题已变更，将按普通问答发送。</span>}
      {skills.active && (
        <div className="row selected-quote">
          <button className="fill" onClick={() => skills.setMenu('repeat')}>
            <span className="cut">连续使用 · {skills.active.template.name}</span>
          </button>
          <IconButton label="停止连续使用" onClick={skills.release}>
            <X />
          </IconButton>
        </div>
      )}
      <textarea
        id="question"
        rows={3}
        aria-label="询问 Vell"
        placeholder="询问 Vell…"
        value={a.prompt}
        onChange={(e) => a.setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === '/' && (!a.prompt || e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            skills.setMenu('choose')
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            submit()
          }
        }}
      />
      <div className="row composer-tools">
        <IconButton label="本次资料" disabled={files.reading} onClick={() => setDialog('materials')}>
          <Paperclip />
        </IconButton>
        <IconButton
          label="提示模板"
          title="技能与提示模板（/）"
          aria-keyshortcuts="Control+/ Meta+/"
          onClick={() => skills.setMenu('manage')}
        >
          <NotebookTabs />
        </IconButton>
        <IconButton
          label="发送预览"
          disabled={files.reading || !!a.running}
          onClick={() => {
            if (!skills.promptAgain()) setDialog('send')
          }}
        >
          <Eye />
        </IconButton>
        <button
          className="model fill cut"
          onClick={configure}
          title={settings.provider === 'codex' ? modelDestination(settings) : settings.baseUrl}
        >
          {remote && '远端 · '}
          {modelLabel(settings) || '选择模型'}
        </button>
        <button
          className="ghost"
          aria-pressed={attachHistory}
          aria-label="附带历史对话"
          disabled={a.isolated}
          title={
            a.isolated
              ? '仅使用本轮资料'
              : attachHistory
                ? '附带当前对话最近六轮，点击关闭'
                : '不附带历史对话，点击开启'
          }
          onClick={() =>
            edit((p) => {
              p.assistantHistory = !attachHistory
            })
          }
        >
          {attachHistory ? (rounds ? '附 ' + rounds + ' 轮' : '附历史') : '仅本轮'}
        </button>
        {a.running ? (
          <IconButton label="停止" onClick={a.stop}>
            <Square />
          </IconButton>
        ) : (
          <IconButton
            label="发送"
            className="send"
            disabled={files.reading || !a.prompt.trim()}
            onClick={submit}
          >
            <ArrowUp />
          </IconButton>
        )}
      </div>
      <Suspense fallback={null}>
        {dialog === 'materials' && (
          <Materials
            incoming={files.incoming}
            project={project}
            assistant={a}
            settings={settings}
            edit={edit}
            onClose={close}
          />
        )}
        {dialog === 'send' && (
          <SendPreview project={project} assistant={a} settings={settings} onClose={close} />
        )}
        {skills.menu && (
          <Templates
            project={project}
            edit={edit}
            workspace={workspace}
            update={update}
            manage={skills.menu === 'manage'}
            onClose={() => skills.setMenu(undefined)}
            onApply={skills.apply}
            repeat={skills.active}
            onRelease={skills.release}
            current={skills.menu === 'repeat' ? skills.active : undefined}
          />
        )}
      </Suspense>
    </div>
  )
}
