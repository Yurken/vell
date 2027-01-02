import { guardDraftNavigation } from './shared/useDialogDraft'
import { TaskArea, TaskSlot } from './shared/TaskArea'
import { lazy, Suspense, useEffect, useState } from 'react'
import { checkAtStartup } from './features/preferences/appUpdates'
import { useRightAssistant } from './features/codex/session'
import { useMcpLifecycle } from './features/mcp/session'
import { ToolApproval } from './features/mcp/ToolApproval'
import { dragRegion, useWindowChrome } from './features/workspace/useWindowChrome'
import { scrollView } from './features/workspace/edits'
import { LockBoundary } from './features/preferences/LockBoundary'
import { WorkspaceOverlays } from './features/workspace/WorkspaceOverlays'
import { useModelSession, type ApplySettings } from './features/workspace/useModelSession'
import { type Workspace } from './shared/model'
import { useWorkflow } from './features/workspace/useWorkflow'
import { SaveAlert } from './features/workspace/SaveAlert'
import { Sidebar, WorkspaceToolbar } from './features/workspace/Navigation'
import { foldedName, projectNames } from './features/workspace/projectNames'
import { pageTitle } from './features/workspace/usePageNavigation'
import { SidebarToggle } from './features/workspace/SidebarHeader'
import { useWorkspace, workspaceStore as store } from './features/workspace/useWorkspace'
import { SplitPane } from './features/workspace/SplitPane'
import { PaperView } from './features/workspace/PaperView'
import { Evidence } from './features/research/Evidence'
import { Home } from './features/workspace/Home'
import { SidePanel } from './features/assistant/SidePanel'
import { PanelHost } from './features/assistant/PanelHost'
import { usePanelWindow } from './features/workspace/usePanelWindow'
import { Editor } from './features/writing/Editor'
import { Library } from './features/library/Library'
import { Experiments } from './features/experiments/Experiments'
import { DirectoryStore } from './features/experiments/useExperimentDirectory'
import { Submission } from './features/submission/Submission'

const Notes = lazy(() => import('./features/notes/Notes').then(({ Notes }) => ({ default: Notes })))
const CompilePane = lazy(() => import('./features/writing/CompilePane'))
const MindMaps = lazy(() => import('./features/mindmap/MindMaps'))
const Plots = lazy(() => import('./features/plots/Plots'))
const GitWorkspace = lazy(() => import('./features/git/GitWorkspace'))

export default function App() {
  useWindowChrome()
  useMcpLifecycle()
  const { data, status, error } = useWorkspace()
  const modelSession = useModelSession(data)
  const panel = usePanelWindow()
  if (!data)
    return (
      <div className="empty" {...dragRegion}>
        {error || '正在打开工作区…'}
        {error && (
          <button className="btn" onClick={() => location.reload()}>
            重新加载
          </button>
        )}
      </div>
    )
  return (
    <LockBoundary policy={data.privacyLock} theme={data.theme} companion={panel.popup}>
      {error && <SaveAlert error={error} data={data} conflict={status === 'conflict'} />}
      <DirectoryStore.Provider value={store}>
        <TaskArea key={data.active}>
          <WorkArea
            workspace={data}
            panel={panel}
            {...modelSession}
            saveStatus={error ? '未保存' : status === 'ready' ? '已保存到本机' : '正在保存…'}
          />
        </TaskArea>
      </DirectoryStore.Provider>
      <ToolApproval />
    </LockBoundary>
  )
}

function WorkArea({
  workspace,
  panel,
  apiKey,
  applySettings,
  saveStatus,
}: {
  workspace: Workspace
  panel: ReturnType<typeof usePanelWindow>
  apiKey: string
  applySettings: ApplySettings
  saveStatus: string
}) {
  const workflow = useWorkflow(workspace, apiKey, applySettings, panel.popup)
  useEffect(checkAtStartup, [])
  // Keep expanded history mounted logically while a record is open on another page.
  const [journeyLimit, setJourneyLimit] = useState(8)
  const {
    common,
    onInsertRun,
    project,
    edit,
    layout,
    setOverlay,
    nav,
    files,
    paper,
    configure,
    assistant,
    split,
    compiler,
    comparing,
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
  const key = foldedName(project.name)
  const displayName = workspace.projects.some(
    (item) => item.id !== project.id && foldedName(item.name) === key,
  )
    ? (projectNames(workspace.projects).get(project.id) ?? project.name)
    : project.name
  const rail = layout.sidebar === 'compact'
  const divided = !!split || comparing
  const rightOpen = layout.right && !divided
  const right = useRightAssistant()
  const dock = () => {
    if (comparing) compiler.close()
    if (split) nav.suspendSplit()
    panel.dock()
  }
  const rightToggle = (
    <SidebarToggle
      side="right"
      codex={right.mode === 'codex'}
      detached={!!panel.popup}
      expanded={rightOpen}
      toggle={() => {
        if (panel.popup) dock()
        else if (rightOpen) layout.setRight(false)
        else {
          assistant.setMode('assist')
          showRight()
        }
      }}
    />
  )
  return (
    <div
      id="shell"
      onClickCapture={(e) => {
        // Preserve the active draft if a page or record switch would unmount it.
        const target = (e.target as Element).closest('button')
        if (!target || target.closest('dialog, .task-panel')) return
        if (
          target.closest(
            '#left .nav, #rail nav, #rail .rail-main, .top .toolbar-start, .workspace-search, .page-actions, .lib-entry, .nt-item, .split-head',
          ) &&
          !target.matches('[data-sidebar-toggle="left"], .lib-detail-toggle') &&
          guardDraftNavigation()
        ) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      data-codex={
        right.mode === 'codex' && assistant.mode === 'assist' ? (right.wide ? 'wide' : 'open') : undefined
      }
      className={
        (layout.left ? '' : 'no-left ') + (layout.right ? '' : 'no-right ') + (divided ? 'split' : '')
      }
    >
      {layout.sidebar !== 'hidden' && (
        <Sidebar
          compact={rail}
          project={project}
          displayName={displayName}
          go={nav.activate}
          pick={nav.pick}
          theme={workspace.theme}
          setTheme={(v) =>
            store.edit((w) => {
              w.theme = v
            })
          }
          hiddenTabs={workspace.hiddenTabs}
          show={(name) => (name === 'projects' ? setOverlay(name) : workflow.preferences(name))}
          toggle={layout.toggleLeft}
          saveStatus={files.busy ? '正在导入…' : saveStatus}
        />
      )}
      <main id="middle" aria-label={pageTitle(project, view)}>
        <WorkspaceToolbar
          project={project}
          displayName={displayName}
          nav={nav}
          tools={workflow.toolLauncher}
          openLeft={layout.sidebar === 'hidden' ? layout.toggleLeft : undefined}
          searching={workflow.overlay === 'search'}
          openSearch={() => setOverlay(workflow.overlay === 'search' ? undefined : 'search')}
          focus={layout.focus}
          toggleFocus={layout.toggleFocus}
          onSplit={() => {
            if (comparing) compiler.close()
            nav.toggleSplit()
          }}
          rightToggle={layout.narrow && rightOpen ? null : rightToggle}
        />
        <TaskSlot />
        {paper ? (
          <PaperView
            figureModel={workflow.figureModel}
            translationModel={workflow.translationModel}
            studyRunner={assistant.studyRunner}
            pick={nav.pick}
            studyId={nav.study?.paperId === paper.id ? nav.study.id : undefined}
            studyPage={nav.study?.paperId === paper.id ? nav.study.page : undefined}
            consumedStudy={nav.consumedStudy}
            prepare={prepare}
            key={paper.id}
            project={project}
            edit={edit}
            paper={paper}
            onMore={research.setSelected}
            onClip={workflow.onClip}
            onUses={workflow.openUses}
            onAsk={(source) =>
              prepare({
                prompt: '解释这段原文，并说明适用条件。',
                materials: [
                  { label: paper.title + ' · 第 ' + source.page + ' 页', text: source.quote, source },
                ],
              })
            }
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
              if (Math.abs(n - top) > 1) edit(scrollView(view, n))
            }}
          >
            {view === 'home' && (
              <Home
                {...common}
                journey={{ limit: journeyLimit, more: () => setJourneyLimit((n) => n + 8) }}
                resume={nav.resume}
                choose={files.choose}
                onExample={example}
                onCreate={() => setOverlay('projects')}
                newNote={() => note()}
              />
            )}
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
                discover={workflow.discoveryTrail.request ?? research.discovery}
                onDiscoverClosed={
                  workflow.discoveryTrail.request ? workflow.discoveryTrail.consumed : research.consumed
                }
                retainDiscovery={workflow.discoveryTrail.retain}
              />
            )}
            {view === 'notes' && (
              <Suspense fallback={<div className="empty">正在打开笔记…</div>}>
                <Notes
                  key={project.id}
                  {...common}
                  onInsert={setInsert}
                  noteId={nav.noteId}
                  noteTarget={nav.noteTarget}
                  consumedNoteTarget={nav.consumedNoteTarget}
                  setNoteId={nav.setNoteId}
                />
              </Suspense>
            )}
            {view === 'mindmap' && (
              <Suspense fallback={<div className="empty">正在打开思维导图…</div>}>
                <MindMaps {...common} />
              </Suspense>
            )}
            {view === 'write' && (
              <Editor
                key={nav.writeKey}
                texTarget={nav.texTarget}
                consumedTexTarget={nav.consumedTexTarget}
                history={store.draftHistory}
                compile={compiler.preview}
                compileBusy={!!compiler.busy}
                {...common}
                showSources={() => {
                  assistant.setMode('sources')
                  showRight()
                }}
              />
            )}
            {view === 'experiments' && <Experiments {...common} onInsertRun={onInsertRun} />}
            {view === 'git' && (
              <Suspense fallback={<div className="empty">正在打开 Git 仓库…</div>}>
                <GitWorkspace project={project} record={common.record} />
              </Suspense>
            )}
            {view === 'plots' && (
              <Suspense fallback={<div className="empty">正在打开绘图…</div>}>
                <Plots {...common} assistant={assistant} />
              </Suspense>
            )}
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
        <div className="workspace-status">
          {workflow.toast && <div role="status" className="toast">{workflow.toast}</div>}
        </div>
      </main>
      {comparing ? (
        <Suspense fallback={null}>
          <CompilePane compiler={compiler} project={project} edit={edit} sidebar={layout.sidebar} />
        </Suspense>
      ) : (
        split && <SplitPane paper={split} workflow={workflow} />
      )}
      {(rightOpen || panel.popup || right.port) && (
        <PanelHost popup={panel.popup}>
          <SidePanel
            models={workflow.models}
            skills={workflow.toolLauncher}
            resume={nav.resume}
            detached={!!panel.popup}
            panelVisible={rightOpen || !!panel.popup}
            closePanel={panel.popup ? dock : () => layout.setRight(false)}
            toggleWindow={panel.popup ? dock : () => void panel.detach(common.notify)}
            rightToggle={layout.narrow && !panel.popup && rightToggle}
            drop={workflow.drops.chat}
            workspace={workspace}
            update={store.edit}
            {...common}
            assistant={assistant}
            settings={workspace.settings}
            onNote={(t, s, web) => note(t, s, true, web)}
            onInsert={setInsert}
          />
        </PanelHost>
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
