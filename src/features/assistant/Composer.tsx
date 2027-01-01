import { MemoryCommandOptions, MemoryManager } from './Memory'
import { AgentScope } from './AgentScope'
import { shorten } from './shared'
import { useChatDrop } from './useChatDrop'
import { ChatImages } from './ChatImages'
import { imagePrompt, useImagePaste } from './useImagePaste'
import type { ChatDrop } from '../imports/useDrops'
import { ArrowUp, BookmarkPlus, ImagePlus, Paperclip, Plus, Square, X } from 'lucide-react'
import { lazy, Suspense, useRef, useState } from 'react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import type { ToolAccess } from '../tools/Tools'
import { IconButton } from '../../shared/ui'
import { QuestionTransfer } from './QuestionHandoff'
import type { Project, EditProject, Source, Workspace, EditWorkspace } from '../../shared/model'
import type { Assistant } from './useAssistant'
import { useSelectionRevocation } from '../../shared/useSelectionRevocation'
import { duplicateRunNames } from '../experiments/runNames'
import { useSkills } from './useSkills'
import { Templates } from './Templates'
import { ModelSelector } from './ModelSelector'
import { ContextMeter } from './ContextMeter'
import { contextWindow, currentContext } from './conversation'
import { memoryContext } from './memories'
import type { ModelSwitch } from './useModelSwitch'
import type { Hit } from '../workspace/find'

const Materials = lazy(() => import('./Materials').then((m) => ({ default: m.Materials })))

function blankLine({ selectionStart, selectionEnd, value }: HTMLTextAreaElement) {
  if (selectionStart !== selectionEnd) return false
  const start = value.slice(0, selectionStart).lastIndexOf('\n') + 1
  const end = value.indexOf('\n', selectionStart)
  return !value.slice(start, end < 0 ? undefined : end).trim()
}

type Props = {
  pick: (hit: Hit) => void
  openSource: (source: Source) => void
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
  pick,
  openSource,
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
  const [memoryOpen, setMemoryOpen] = useState(false)
  const [materialsOpen, setMaterialsOpen] = useState(false)
  const skills = useSkills(project, workspace, a)
  const files = useChatDrop(drop, a, () => setMaterialsOpen(true))
  const paste = useImagePaste(
    a.images,
    (items) =>
      a.setMaterials([...a.materials, ...items.map((item) => ({ ...item, external: true, text: '' }))]),
    models.notify,
    !!a.transfer.pending || materialsOpen || memoryOpen || files.reading,
    { project: project.id, mode: 'vell', scope: project.sessionId },
  )
  const imageInput = useRef<HTMLInputElement>(null)
  const reading = files.reading || paste.reading
  const documents = a.materials.filter((item) => !item.image)
  function remove(id: string) {
    a.setMaterials(a.materials.filter((item) => item.id !== id))
  }
  const close = () => {
    setMaterialsOpen(false)
    files.clear()
  }
  const externalSelection = a.materials.some((m) => m.captureOrigin === 'external')
  useSelectionRevocation(() => {
    if (externalSelection || a.images.length) close()
  })
  const runNames = a.materials.some((item) => item.searchOrigin && item.runId)
    ? duplicateRunNames(project.runs)
    : undefined
  const memory = a.memory
  function submit() {
    if (reading || paste.isPending() || !a.question || a.running) return
    if (memory || !skills.promptAgain()) void a.send()
  }

  return (
    <div className="composer" aria-busy={reading}>
      {(drop.over || reading) && (
        <div role="status" className="chat-drop">
          <Paperclip />
          {reading ? '正在读取文件…' : '松开以添加到当前任务'}
        </div>
      )}
      <QuestionTransfer transfer={a.transfer} />
      {settings.tools !== false && (
        <AgentScope
          agent={a.agent}
          running={!!a.running || reading}
          memories={() => setMemoryOpen(true)}
          restoreScope={a.restoreScope}
        />
      )}
      {memoryOpen && (
        <MemoryManager
          project={project}
          pick={pick}
          openSource={openSource}
          organize={() => {
            setMemoryOpen(false)
            skills.setMenu('wiki')
          }}
          selected={a.materials}
          planned={
            a.question && !memory && a.agent.access && !a.isolated
              ? memoryContext(project, a.question, a.question, contextWindow(settings)).selected
              : undefined
          }
          edit={edit}
          onPause={a.toggleMemoryPause}
          invalidate={(id) => {
            if (a.materials.some((item) => item.memoryId === id))
              a.setMaterials(a.materials.filter((item) => item.memoryId !== id))
          }}
          onClose={() => setMemoryOpen(false)}
        />
      )}
      {memory && (
        <MemoryCommandOptions
          memory={memory}
          change={(draft) => {
            a.setPrompt(draft)
            a.focusInput()
          }}
        />
      )}
      <ChatImages images={a.images} remove={remove} />
      {documents.length > 0 && (
        <div className="scroller assistant-files">
          {documents.map((item) => (
            <div className="row selected-quote" key={item.id}>
              <button className="fill" title={shorten(item.text, 400)} onClick={() => setMaterialsOpen(true)}>
                <span className="cut">
                  {item.searchOrigin && item.runId && runNames?.has(item.runId)
                    ? '实验 · ' + runNames.get(item.runId)
                    : item.label}
                </span>
              </button>
              <IconButton label={'移除 ' + item.label} onClick={() => remove(item.id)}>
                <X />
              </IconButton>
            </div>
          ))}
        </div>
      )}
      {a.canQuery && (
        <label className="row hint">
          <input
            type="checkbox"
            checked={a.onDemand}
            onChange={(event) => a.setOnDemand(event.target.checked)}
          />
          仅按需读取勾选的实验
        </label>
      )}
      {a.hasComparison && !a.matrix && <span className="hint">对比范围已变化，请重新选择文献。</span>}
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
        ref={a.questionInput}
        rows={3}
        aria-label="Vell 任务说明"
        aria-keyshortcuts="/ Control+/ Meta+/"
        placeholder={a.images.length ? imagePrompt : '描述要完成的任务，或输入 / 查找技能'}
        value={a.prompt}
        onPaste={paste.onPaste}
        onChange={(e) => {
          const value = e.currentTarget.value
          // Virtual keyboards can insert a slash without emitting a keydown.
          if (!a.prompt && (value === '/' || value === '／') && !(e.nativeEvent as InputEvent).isComposing)
            skills.choose()
          else a.setPrompt(value)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if ((e.key === '/' || e.key === '／') && (e.ctrlKey || e.metaKey || blankLine(e.currentTarget))) {
            e.preventDefault()
            if (!e.repeat) skills.choose()
            return
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            submit()
          }
        }}
      />
      <div className="row composer-tools">
        <ToolbarIcon
          label="本次资料"
          title="添加资料"
          disabled={reading}
          onClick={() => setMaterialsOpen(true)}
        >
          <Plus />
        </ToolbarIcon>
        <input
          hidden
          type="file"
          ref={imageInput}
          accept=".png,.jpg,.jpeg,.webp"
          multiple
          aria-label="选择对话图片"
          onChange={(event) => {
            paste.addImages(Array.from(event.currentTarget.files ?? []))
            event.currentTarget.value = ''
            a.focusInput()
          }}
        />
        <ToolbarIcon
          label="添加图片"
          title="添加图片"
          disabled={reading || !!a.transfer.pending}
          onClick={() => imageInput.current?.click()}
        >
          <ImagePlus />
        </ToolbarIcon>
        <ModelSelector models={models} ready={a.ready} disabled={reading} onSwitched={a.focusInput} />
        <ContextMeter
          stats={currentContext(project, settings, a.ready)}
          pending={a.ready ? '等待当前模型报告上下文用量' : '连接模型后显示上下文用量'}
        />
        {a.running ? (
          <IconButton label="停止" onClick={a.stop}>
            <Square />
          </IconButton>
        ) : (
          <IconButton
            label={memory ? '保存长期记忆' : '执行任务'}
            className="send"
            disabled={reading || !a.question}
            onClick={submit}
          >
            {memory ? <BookmarkPlus /> : <ArrowUp />}
          </IconButton>
        )}
      </div>
      <Suspense fallback={null}>
        {materialsOpen && (
          <Materials
            incoming={files.incoming}
            project={project}
            assistant={a}
            settings={settings}
            edit={edit}
            onClose={close}
          />
        )}
        {skills.menu && (
          <Templates
            project={project}
            edit={edit}
            workspace={workspace}
            update={update}
            actions={actions}
            onClose={() => skills.setMenu(undefined)}
            canExecute={
              !memory && a.ready && settings.tools !== false && !reading && !a.running && !a.transfer.pending
            }
            onApply={skills.apply}
            repeat={skills.active}
            onRelease={skills.release}
            current={skills.current}
            wikiIssue={
              settings.tools === false
                ? '请先在设置中启用 Vell 工具。'
                : !a.agent.enabled
                  ? '请先在工作范围中允许 Vell 查阅当前项目。'
                  : reading || a.running || a.transfer.pending
                    ? '请先完成当前任务。'
                    : undefined
            }
          />
        )}
      </Suspense>
    </div>
  )
}
