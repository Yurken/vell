import { lazy, Suspense } from 'react'
import { Dialog } from '../../shared/ui'
import type { Workspace } from '../../shared/model'
import type { ApplySettings } from './useModelSession'
import type { useWorkflow } from './useWorkflow'
import { workspaceStore as store } from './useWorkspace'
import { ResearchDialogs } from '../research/ResearchDialogs'
import { ReturnAction } from './ReturnAction'
const ToolPanel = lazy(() => import('../tools/ToolPanel'))
const InsertDialog = lazy(() => import('../writing/InsertDialog').then((m) => ({ default: m.InsertDialog })))
const RunPreview = lazy(() => import('../experiments/RunPreview').then((m) => ({ default: m.RunPreview })))

const DropDialog = lazy(() => import('../imports/DropDialog').then((m) => ({ default: m.DropDialog })))
const Preferences = lazy(() => import('../preferences/Preferences').then((m) => ({ default: m.Preferences })))
const SearchDialog = lazy(() => import('../search/SearchDialog').then((m) => ({ default: m.SearchDialog })))
const ProjectDialog = lazy(() =>
  import('../workspace/WorkspaceDialogs').then((m) => ({ default: m.ProjectDialog })),
)
const TemporaryReader = lazy(() =>
  import('../preview/TemporaryReader').then((m) => ({ default: m.TemporaryReader })),
)
const SelectedCapture = lazy(() => import('./SelectedCapture').then((m) => ({ default: m.SelectedCapture })))
const CaptureDialog = lazy(() =>
  import('../workspace/CaptureDialog').then((m) => ({ default: m.CaptureDialog })),
)
const BackupDialog = lazy(() => import('../backup/BackupDialog').then((m) => ({ default: m.BackupDialog })))
const GlobalLibrary = lazy(() =>
  import('../workspace/GlobalLibrary').then((m) => ({ default: m.GlobalLibrary })),
)
const Settings = lazy(() => import('../assistant/Settings').then((m) => ({ default: m.Settings })))

type Props = {
  workspace: Workspace
  apiKey: string
  applySettings: ApplySettings
  workflow: ReturnType<typeof useWorkflow>
}
export function WorkspaceOverlays({ workspace, apiKey, applySettings, workflow }: Props) {
  const {
    common,
    overlay,
    close,
    files,
    nav,
    prepare,
    note,
    setInsert,
    onInsertRun,
    project,
    edit,
    go,
    openSource,
    research,
    insert,
    apply,
    toast,
    assistant,
    setOverlay,
    configure,
  } = workflow
  return (
    <>
      <Suspense fallback={null}>
        {workflow.drops.pending && (
          <DropDialog
            drop={workflow.drops.pending}
            close={workflow.drops.close}
            enabled={!!workspace.desktopShortcut}
            note={note}
            {...common}
          />
        )}
        {overlay === 'preferences' && (
          <Preferences
            workspace={workspace}
            update={store.edit}
            onClose={close}
            configure={configure}
            backup={() => setOverlay('backup')}
          />
        )}
        {overlay === 'temporary' && (
          <TemporaryReader
            apiKey={apiKey}
            workspace={workspace}
            initial={workflow.dropped}
            onClose={close}
            blocked={files.busy || !!assistant.running}
          />
        )}
        {overlay === 'capture' && workflow.captureSeed.seed && (
          <SelectedCapture
            {...common}
            seed={workflow.captureSeed.seed}
            clear={workflow.captureSeed.clear}
            onInsert={setInsert}
            onClose={close}
          />
        )}
        {overlay === 'capture' && !workflow.captureSeed.seed && (
          <CaptureDialog
            {...common}
            onInsert={setInsert}
            selection={!!workspace.selectionShortcut}
            enabled={!!workspace.desktopShortcut}
            onClose={close}
            onNote={note}
            onPage={(web) => note(web.quote, undefined, false, web)}
          />
        )}
        {overlay === 'backup' && <BackupDialog onClose={close} />}
        <ResearchDialogs project={project} edit={edit} research={research} />
        {overlay === 'global' && <GlobalLibrary workspace={workspace} edit={edit} go={go} onClose={close} />}
        {workflow.toolLauncher.mode && (
          <ToolPanel
            {...common}
            mode={workflow.toolLauncher.mode}
            setMode={workflow.toolLauncher.setMode}
            newNote={(text, source, web) => note(text, source, false, web)}
          />
        )}
        {overlay === 'search' && (
          <SearchDialog
            workspaceSearch={workflow.workspaceSearch}
            launch={workflow.toolLauncher.launch}
            onSplit={nav.showInSplit}
            prepare={prepare}
            onNote={note}
            onInsert={setInsert}
            project={project}
            onClose={close}
            onPick={nav.pick}
          />
        )}
        {nav.removedSource && (
          <Dialog title="恢复文献？" onClose={nav.cancelRestore}>
            <strong>
              {project.removedPapers?.find((x) => x.paper.id === nav.removedSource?.paperId)?.paper.title}
            </strong>
            <p>
              将文献及原有标注恢复到「{project.name}」，打开第 {nav.removedSource.page} 页。
            </p>
            <div className="actions">
              <button className="btn" onClick={nav.cancelRestore}>
                取消
              </button>
              <button className="btn primary" onClick={nav.confirmRestore}>
                恢复并定位
              </button>
            </div>
          </Dialog>
        )}
        {nav.run && (
          <RunPreview
            edit={edit}
            returnAction={
              nav.fromSearch &&
              nav.searchReturn?.runId === nav.run.id && <ReturnAction action={nav.searchReturn} />
            }
            project={project}
            run={nav.run}
            pick={nav.pick}
            openSource={openSource}
            onClose={nav.closeRun}
            onInsert={nav.fromSearch || nav.run.status === '计划中' ? onInsertRun : undefined}
          />
        )}
        {overlay === 'projects' && (
          <ProjectDialog workspace={workspace} actions={workflow.projectSwitch} onClose={close} />
        )}
        {overlay === 'settings' && (
          <Settings
            initial={workspace.settings}
            apiKey={apiKey}
            workspace={workspace}
            apply={applySettings}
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
      </Suspense>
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
      {workflow.drops.dropping && (
        <div className="drop">
          {workflow.starter ? '松开以打开文件' : '在「' + project.name + '」中打开文件'}
        </div>
      )}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </>
  )
}
