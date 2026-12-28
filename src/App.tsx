import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  uid,
  currentProject,
  currentDraft,
  paperAt,
  type EditProject,
  type Source,
  type Workspace,
  type Run,
} from './shared/model'
import { download } from './shared/files'
import { Sidebar, TabBar, ProjectDialog, SearchDialog } from './features/workspace/Navigation'
import { useNavigation } from './features/workspace/useNavigation'
import { useLayout } from './features/workspace/useLayout'
import { usePapers } from './features/workspace/usePapers'
import { useWorkspace, workspaceStore as store } from './features/workspace/useWorkspace'
import { newNote } from './features/workspace/shared'
import { PaperView } from './features/workspace/PaperView'
import { Home } from './features/workspace/Home'
import { Settings } from './features/assistant/Settings'
import { SidePanel } from './features/assistant/SidePanel'
import { useAssistant } from './features/assistant/useAssistant'
import { Editor } from './features/writing/Editor'
import { applyInsert, type Insert } from './features/writing/shared'
import { InsertDialog } from './features/writing/InsertDialog'
import { Library } from './features/library/Library'
import { RunPreview } from './features/experiments/RunPreview'
import { Experiments } from './features/experiments/Experiments'
import { Submission } from './features/submission/Submission'
import { Notes } from './features/notes/Notes'
import report from '../docs/vell-research-plan.pdf?url'

export default function App() {
  const { data, status, error } = useWorkspace()
  const [key, setKey] = useState('')
  if (!data)
    return (
      <div className="empty">
        {error || '正在打开工作区…'}
        {error && (
          <button className="btn" onClick={() => location.reload()}>
            重新加载
          </button>
        )}
      </div>
    )
  return (
    <>
      {error && (
        <div role="alert" className="save-alert">
          {error}
          <button
            className="btn"
            onClick={() => download('Vell-工作区草稿.json', JSON.stringify(data), 'application/json')}
          >
            导出草稿
          </button>
          {status === 'error' && (
            <button className="btn" onClick={store.flush}>
              重试
            </button>
          )}
        </div>
      )}
      <WorkArea
        key={data.active}
        workspace={data}
        apiKey={key}
        setKey={setKey}
        saveStatus={error ? '未保存' : status === 'ready' ? '已保存到本机' : '正在保存…'}
      />
    </>
  )
}

function WorkArea({
  workspace,
  apiKey,
  setKey,
  saveStatus,
}: {
  workspace: Workspace
  apiKey: string
  setKey: (v: string) => void
  saveStatus: string
}) {
  const project = currentProject(workspace)
  const projectId = project.id
  const edit: EditProject = useCallback(
    (change) =>
      store.edit((w) => {
        const p = w.projects.find((x) => x.id === projectId)
        if (p) change(p)
      }),
    [projectId],
  )
  const [toast, setToast] = useState('')
  const timer = useRef<number | undefined>(undefined)
  const notify = useCallback((s: string) => {
    window.clearTimeout(timer.current)
    setToast(s)
    timer.current = window.setTimeout(() => setToast(''), 3400)
  }, [])
  const layout = useLayout(workspace.theme)
  const { overlay, setOverlay } = layout
  const nav = useNavigation(project, edit, layout.after)
  const { go, openSource } = nav
  const files = usePapers(project, edit, go, notify)
  const paper = paperAt(project)
  const [pageText, setText] = useState<{ key: string; text: string }>()
  const key = paper?.id + ':' + paper?.page
  const configure = () => {
    if (project.messages.some((m) => m.busy)) {
      notify('请先停止当前任务，再更改模型设置')
      return
    }
    setOverlay('settings')
  }
  const assistant = useAssistant(
    project,
    edit,
    workspace.settings,
    apiKey,
    pageText?.key === key ? pageText.text : '',
    configure,
    notify,
  )
  const [insert, setInsert] = useState<Insert>()
  const scroll = useRef<HTMLDivElement>(null)
  const view = project.view
  const top = project.scrolls[view] ?? 0
  const previous = useRef<string>('')
  useLayoutEffect(() => {
    if (scroll.current && previous.current !== view) scroll.current.scrollTop = top
    previous.current = view
  }, [view, top])
  function note(text = '', source?: Source, stay = false) {
    const added = newNote(text, source)
    edit((p) => p.notes.unshift(added))
    nav.setNoteId(added.id)
    if (stay) {
      assistant.setMode('notes')
      layout.showRight()
      notify('已存为笔记')
    } else go('notes')
  }
  const onQuote = (source: Source) => setInsert({ source, text: source.quote })
  const apply = (item: Insert, after: string) => {
    let accepted = false
    edit((p) => {
      accepted = applyInsert(p, item, after)
    })
    if (!accepted) {
      notify('目标已改变，请重新选择')
      return
    }
    const block = currentDraft(currentProject(store.get().data!)).cursor!.blockId
    setInsert(undefined)
    go('write')
    assistant.setMode('sources')
    requestAnimationFrame(() => document.getElementById(block)?.scrollIntoView({ block: 'center' }))
  }
  async function example() {
    try {
      const result = await fetch(report)
      if (!result.ok) throw Error()
      await files.importFiles([
        new File([await result.blob()], 'Vell 科研工作区调研与产品规划.pdf', { type: 'application/pdf' }),
      ])
    } catch {
      notify('示例文件读取失败，请直接导入本地 PDF')
    }
  }
  const common = { project, edit, go, openSource, notify, openRun: nav.openRun }
  const onInsertRun = (run: Run) => setInsert({ text: run.result, run })
  const close = () => setOverlay(undefined)
  return (
    <div id="shell" className={(layout.left ? '' : 'no-left ') + (layout.right ? '' : 'no-right')}>
      {layout.left && (
        <Sidebar
          project={project}
          go={go}
          theme={workspace.theme}
          setTheme={(v) =>
            store.edit((w) => {
              w.theme = v
            })
          }
          show={(name) => (name === 'settings' ? configure() : setOverlay(name))}
          collapse={() => layout.setLeft(false)}
          saveStatus={files.busy ? '正在导入…' : saveStatus}
        />
      )}
      <main id="middle">
        <TabBar
          project={project}
          nav={nav}
          openLeft={layout.left ? undefined : layout.showLeft}
          openSearch={() => setOverlay('search')}
          focus={layout.focus}
          toggleFocus={layout.toggleFocus}
          right={layout.right}
          toggleRight={() => (layout.right ? layout.setRight(false) : layout.showRight())}
        />
        {paper ? (
          <PaperView
            key={paper.id}
            project={project}
            edit={edit}
            paper={paper}
            onText={(text) => setText({ key, text })}
            onClip={(s) => note(s.quote, s, true)}
            onAsk={(s) => {
              assistant.ask(s)
              layout.showRight()
            }}
            onInsert={onQuote}
            onBack={nav.returnFromSource}
          />
        ) : (
          <div
            key={view}
            className="scroller fill"
            ref={scroll}
            onScroll={(e) => {
              const n = e.currentTarget.scrollTop
              if (Math.abs(n - top) > 1)
                edit((p) => {
                  p.scrolls[view] = n
                })
            }}
          >
            {view === 'home' && (
              <Home
                {...common}
                choose={files.choose}
                onExample={example}
                onCreate={() => setOverlay('projects')}
                newNote={() => note()}
              />
            )}
            {(view === 'papers' || view === 'matrix') && (
              <Library {...common} onImport={files.choose} onInsert={onQuote} />
            )}
            {view === 'notes' && (
              <Notes {...common} onInsert={setInsert} noteId={nav.noteId} setNoteId={nav.setNoteId} />
            )}
            {view === 'write' && (
              <Editor
                key={nav.writeKey}
                {...common}
                showSources={() => {
                  assistant.setMode('sources')
                  layout.showRight()
                }}
              />
            )}
            {view === 'experiments' && <Experiments {...common} onInsertRun={onInsertRun} />}
            {view === 'submission' && <Submission {...common} onInsertRun={onInsertRun} />}
          </div>
        )}
      </main>
      <div className="scrim" onClick={layout.after} />
      {layout.right && (
        <SidePanel
          {...common}
          assistant={assistant}
          settings={workspace.settings}
          configure={configure}
          onNote={(t, s) => note(t, s, true)}
          onInsert={setInsert}
        />
      )}
      {overlay === 'search' && <SearchDialog project={project} onClose={close} onPick={nav.pick} />}
      {nav.run && (
        <RunPreview
          project={project}
          run={nav.run}
          openSource={openSource}
          onClose={nav.closeRun}
          onInsert={nav.fromSearch ? onInsertRun : undefined}
        />
      )}
      {overlay === 'projects' && (
        <ProjectDialog
          workspace={workspace}
          update={store.edit}
          onClose={close}
          blocked={files.busy || !!assistant.running}
        />
      )}
      {overlay === 'settings' && (
        <Settings
          initial={workspace.settings}
          apiKey={apiKey}
          apply={(s, k) => {
            store.edit((w) => {
              if (k !== apiKey || JSON.stringify(w.settings) !== JSON.stringify(s)) {
                for (const p of w.projects) p.sessionId = uid()
              }
              w.settings = s
            })
            setKey(k)
          }}
          onClose={close}
        />
      )}
      {insert && (
        <InsertDialog project={project} insert={insert} apply={apply} onClose={() => setInsert(undefined)} />
      )}
      <input
        hidden
        multiple
        type="file"
        accept="application/pdf,.pdf"
        ref={files.input}
        onChange={(e) => {
          void files.importFiles(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      {files.dropping && <div className="drop">将 PDF 导入「{project.name}」</div>}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </div>
  )
}
