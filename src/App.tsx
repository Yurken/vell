import { LockBoundary } from './features/preferences/LockBoundary'
import { WorkspaceOverlays } from './features/workspace/WorkspaceOverlays'
import { useModelSession, type ApplySettings } from './features/workspace/useModelSession'
import { type Workspace } from './shared/model'
import { useWorkflow } from './features/workspace/useWorkflow'
import { download } from './shared/files'
import { Sidebar, TabBar } from './features/workspace/Navigation'
import { useWorkspace, workspaceStore as store } from './features/workspace/useWorkspace'
import { PaperView } from './features/workspace/PaperView'
import { Tools } from './features/tools/Tools'
import { Plan } from './features/research/Plan'
import { Evidence } from './features/research/Evidence'
import { Home } from './features/workspace/Home'
import { SidePanel } from './features/assistant/SidePanel'
import { Editor } from './features/writing/Editor'
import { Library } from './features/library/Library'
import { Experiments } from './features/experiments/Experiments'
import { Submission } from './features/submission/Submission'
import { Notes } from './features/notes/Notes'

export default function App() {
  const { data, status, error } = useWorkspace()
  const modelSession = useModelSession(data)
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
    <LockBoundary policy={data.privacyLock} theme={data.theme}>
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
        {...modelSession}
        saveStatus={error ? '未保存' : status === 'ready' ? '已保存到本机' : '正在保存…'}
      />
    </LockBoundary>
  )
}

function WorkArea({
  workspace,
  apiKey,
  applySettings,
  saveStatus,
}: {
  workspace: Workspace
  apiKey: string
  applySettings: ApplySettings
  saveStatus: string
}) {
  const workflow = useWorkflow(workspace, apiKey)
  const {
    common,
    onInsertRun,
    project,
    edit,
    layout,
    setOverlay,
    nav,
    go,
    files,
    paper,
    key,
    setText,
    configure,
    assistant,
    split,
    showRight,
    prepare,
    research,
    setInsert,
    scroll,
    view,
    top,
    note,
    onQuote,
    example,
  } = workflow
  return (
    <div
      id="shell"
      className={(layout.left ? '' : 'no-left ') + (layout.right ? '' : 'no-right ') + (split ? 'split' : '')}
    >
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
          hiddenTabs={workspace.hiddenTabs}
          show={(name) => (name === 'settings' ? workflow.preferences() : setOverlay(name))}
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
          onSplit={nav.toggleSplit}
          right={layout.right && !split}
          toggleRight={() => {
            if (layout.right && !split) layout.setRight(false)
            else {
              assistant.setMode('assist')
              showRight()
            }
          }}
        />
        {paper ? (
          <PaperView
            pick={nav.pick}
            prepare={prepare}
            key={paper.id}
            project={project}
            edit={edit}
            paper={paper}
            onMore={research.setSelected}
            onText={(text) => setText({ key, text })}
            onClip={(s, text) => note(text ?? s.quote, s, true)}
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
                resume={nav.resume}
                choose={files.choose}
                onExample={example}
                onCreate={() => setOverlay('projects')}
                newNote={() => note()}
              />
            )}
            {view === 'tools' && (
              <Tools
                {...common}
                openCapture={() => setOverlay('capture')}
                temporary={() => setOverlay('temporary')}
                newNote={(text) => note(text)}
                blocked={files.busy || !!assistant.running}
                openGlobal={() => setOverlay('global')}
                openBackup={() => setOverlay('backup')}
              />
            )}
            {view === 'plan' && <Plan {...common} />}
            {view === 'evidence' && <Evidence {...common} />}
            {(view === 'papers' || view === 'matrix') && (
              <Library
                {...common}
                onImport={files.choose}
                onInsert={onQuote}
                onGlobal={() => setOverlay('global')}
                focusCell={nav.focusCell}
                onCellClosed={nav.onCellClosed}
                allowOnline={!!workspace.settings.allowSearch}
                onSettings={configure}
                discover={research.discovery}
                onDiscoverClosed={research.consumed}
              />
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
                  showRight()
                }}
              />
            )}
            {view === 'experiments' && <Experiments {...common} onInsertRun={onInsertRun} />}
            {view === 'submission' && (
              <Submission
                {...common}
                start={nav.submissionStart}
                clearStart={nav.clearStart}
                onInsertRun={onInsertRun}
              />
            )}
          </div>
        )}
      </main>
      <div className="scrim" onClick={layout.after} />
      {split && (
        <div className="split-paper">
          <PaperView
            pick={nav.pick}
            prepare={prepare}
            key={'split' + split.id}
            project={project}
            edit={edit}
            paper={split}
            split
            onMore={research.setSelected}
            onText={() => {}}
            onAsk={(s) =>
              prepare({
                prompt: '解释这段原文，并说明适用条件。',
                materials: [{ label: split.title + ' · 第 ' + s.page + ' 页', text: s.quote, source: s }],
              })
            }
            onClip={(s, text) => note(text ?? s.quote, s, true)}
            onInsert={onQuote}
            onBack={nav.toggleSplit}
          />
        </div>
      )}
      {layout.right && !split && (
        <SidePanel
          workspace={workspace}
          update={store.edit}
          {...common}
          assistant={assistant}
          settings={workspace.settings}
          configure={configure}
          onNote={(t, s, web) => note(t, s, true, web)}
          onInsert={setInsert}
        />
      )}
      <WorkspaceOverlays
        workspace={workspace}
        apiKey={apiKey}
        applySettings={applySettings}
        workflow={workflow}
      />
    </div>
  )
}
