import { useState } from 'react'
import { uid, type Workspace } from './shared/model'
import { useWorkflow } from './features/workspace/useWorkflow'
import { download } from './shared/files'
import { Sidebar, TabBar } from './features/workspace/Navigation'
import { SearchDialog } from './features/search/SearchDialog'
import { ProjectDialog } from './features/workspace/WorkspaceDialogs'
import { TemporaryReader } from './features/preview/TemporaryReader'
import { CaptureDialog } from './features/workspace/CaptureDialog'
import { useWorkspace, workspaceStore as store } from './features/workspace/useWorkspace'
import { PaperView } from './features/workspace/PaperView'
import { Tools } from './features/tools/Tools'
import { BackupDialog } from './features/backup/BackupDialog'
import { Plan } from './features/research/Plan'
import { Evidence } from './features/research/Evidence'
import { ResearchDialogs } from './features/research/ResearchDialogs'
import { GlobalLibrary } from './features/workspace/GlobalLibrary'
import { Home } from './features/workspace/Home'
import { Settings } from './features/assistant/Settings'
import { SidePanel } from './features/assistant/SidePanel'
import { Editor } from './features/writing/Editor'
import { InsertDialog } from './features/writing/InsertDialog'
import { Library } from './features/library/Library'
import { RunPreview } from './features/experiments/RunPreview'
import { Experiments } from './features/experiments/Experiments'
import { Submission } from './features/submission/Submission'
import { Notes } from './features/notes/Notes'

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
  const {
    common,
    onInsertRun,
    close,
    project,
    edit,
    layout,
    overlay,
    setOverlay,
    nav,
    go,
    openSource,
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
    insert,
    setInsert,
    scroll,
    view,
    top,
    note,
    onQuote,
    apply,
    example,
    toast,
  } = useWorkflow(workspace, apiKey)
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
            {view === 'submission' && <Submission {...common} onInsertRun={onInsertRun} />}
          </div>
        )}
      </main>
      <div className="scrim" onClick={layout.after} />
      {split && (
        <div className="split-paper">
          <PaperView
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
          onNote={(t, s) => note(t, s, true)}
          onInsert={setInsert}
        />
      )}
      {overlay === 'temporary' && (
        <TemporaryReader project={project} onClose={close} keep={files.importFiles} />
      )}
      {overlay === 'capture' && (
        <CaptureDialog {...common} enabled={!!workspace.desktopShortcut} onClose={close} onNote={note} />
      )}
      {overlay === 'backup' && <BackupDialog onClose={close} />}
      <ResearchDialogs project={project} edit={edit} research={research} />
      {overlay === 'global' && <GlobalLibrary workspace={workspace} edit={edit} go={go} onClose={close} />}
      {overlay === 'search' && (
        <SearchDialog
          prepare={prepare}
          onNote={note}
          onInsert={setInsert}
          project={project}
          onClose={close}
          onPick={nav.pick}
        />
      )}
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
              if (
                k !== apiKey ||
                JSON.stringify({ ...w.settings, allowSearch: undefined }) !==
                  JSON.stringify({ ...s, allowSearch: undefined })
              ) {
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
        <InsertDialog
          project={project}
          edit={edit}
          insert={insert}
          apply={apply}
          onClose={() => setInsert(undefined)}
        />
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
