import { AgentScope } from './AgentScope'
import { useChatDrop } from './useChatDrop'
import type { ChatDrop } from '../imports/useDrops'
import { ArrowUp, NotebookTabs, Paperclip, Square, X } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { ToolIcon, type ToolAccess } from '../tools/Tools'
import { suggestedAction, unavailable } from '../tools/catalog'
import { IconButton } from '../../shared/ui'
import { QuestionTransfer } from './QuestionHandoff'
import type { Project, EditProject, Workspace, EditWorkspace } from '../../shared/model'
import type { Assistant } from './useAssistant'
import { useSelectionRevocation } from '../../shared/useSelectionRevocation'
import { duplicateRunNames } from '../experiments/runNames'
import { useSkills } from './useSkills'
import { SendPreview } from './ScopePreview'
import { ModelSelector } from './ModelSelector'
import type { ModelSwitch } from './useModelSwitch'
import { localEndpoint } from './shared'

const Materials = lazy(() => import('./Materials').then((m) => ({ default: m.Materials })))
const Templates = lazy(() => import('./Templates').then((m) => ({ default: m.Templates })))

type Props = {
  models: ModelSwitch
  actions: ToolAccess
  drop: ChatDrop
  workspace: Workspace
  update: EditWorkspace
  project: Project
  edit: EditProject
  settings: Workspace['settings']
  assistant: Assistant
}

export function Composer({
  models,
  actions,
  drop,
  project,
  edit,
  settings,
  assistant: a,
  workspace,
  update,
}: Props) {
  const [dialog, setDialog] = useState<'materials' | 'send'>()
  const skills = useSkills(project, workspace, a)
  const suggestion = suggestedAction(a.prompt)
  const files = useChatDrop(drop, a, () => setDialog('materials'))
  const close = () => {
    setDialog(undefined)
    files.clear()
  }
  const externalSelection = a.materials.some((m) => m.captureOrigin === 'external')
  useSelectionRevocation(() => {
    if (externalSelection) close()
  })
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
      {settings.tools !== false && <AgentScope agent={a.agent} running={!!a.running} />}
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
      {suggestion && (
        <button
          className="ghost selected-quote"
          disabled={unavailable(suggestion.id, actions.blocked)}
          onClick={() => actions.launch(suggestion.id)}
        >
          <ToolIcon id={suggestion.id} />
          使用技能 · {suggestion.name}
        </button>
      )}
      <textarea
        id="question"
        ref={a.questionInput}
        rows={3}
        aria-label="询问 Vell"
        placeholder={a.agent.access ? '让 Vell 在项目中完成任务…' : '询问 Vell…'}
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
        <ToolbarIcon
          label="技能"
          title="技能与提示模板"
          aria-keyshortcuts="Control+/ Meta+/"
          onClick={() => skills.setMenu('choose')}
        >
          <NotebookTabs />
        </ToolbarIcon>
        <ModelSelector
          models={models}
          ready={a.ready}
          disabled={files.reading}
          onSwitched={a.focusInput}
        />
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
            actions={actions}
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
