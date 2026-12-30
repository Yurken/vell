import { lazy, Suspense } from 'react'
import { Dialog } from '../../shared/ui'
import type { Workspace } from '../../shared/model'
import type { ApplySettings } from './useModelSession'
import type { useWorkflow } from './useWorkflow'
import { workspaceStore as store } from './useWorkspace'
import { ResearchDialogs } from '../research/ResearchDialogs'
import { WorkspacePermission } from '../assistant/AgentScope'
import { ActionApproval } from '../actions/ActionApproval'
import { modelDestination } from '../assistant/profiles'
import { TransferDialog } from '../assistant/QuestionHandoff'
import { ReturnAction } from './ReturnAction'
const AnnotationUses = lazy(() => import('../annotations/AnnotationUses'))
const Discovery = lazy(() => import('../library/Discovery').then((m) => ({ default: m.Discovery })))
const ToolPanel = lazy(() => import('../tools/ToolPanel'))
const CompileDialog = lazy(() => import('../writing/CompileDialog').then((m) => ({ default: m.CompileDialog })))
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
  const temporaryKey = workflow.starter ? apiKey : undefined
  return (
    <>
      <ActionApproval projectId={project.id} models={workflow.models} />
      <WorkspacePermission
        agent={assistant.agent}
        project={project.name}
        destination={modelDestination(workspace.settings)}
      />
      {workflow.annotationUses && (
        <Suspense fallback={null}>
          <AnnotationUses
            {...workflow.annotationUses}
            project={project}
            edit={edit}
            close={workflow.closeUses}
            pick={nav.pick}
          />
        </Suspense>
      )}
      <Suspense fallback={null}>
        {workflow.compilePreview && <CompileDialog project={project} {...workflow.compilePreview} />}
        {workflow.drops.pending && (
          <DropDialog
            temporaryKey={temporaryKey}
            drop={workflow.drops.pending}
            close={workflow.drops.close}
            workspace={workspace}
            blocked={files.busy || !!assistant.running}
            {...common}
          />
        )}
        {(overlay === 'preferences' || overlay === 'mcp' || overlay === 'updates') && (
          <Preferences
            key={overlay}
            initial={overlay === 'mcp' ? 'MCP' : overlay === 'updates' ? '关于' : '通用'}
            busy={files.busy || !!assistant.running}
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
            temporaryKey={temporaryKey}
            {...common}
            seed={workflow.captureSeed.seed}
            clear={workflow.captureSeed.clear}
            workspace={workspace}
            blocked={files.busy || !!assistant.running}
            onInsert={(item, accepted) => setInsert(item, accepted, workflow.captureSeed.seed?.external)}
            onClose={close}
          />
        )}
        {overlay === 'capture' && !workflow.captureSeed.seed && (
          <CaptureDialog
            temporaryKey={temporaryKey}
            {...common}
            onInsert={setInsert}
            workspace={workspace}
            blocked={files.busy || !!assistant.running}
            onClose={close}
          />
        )}
        {overlay === 'backup' && (
          <BackupDialog onClose={close} initial={workflow.actionArchive ?? workflow.archive} />
        )}
        <ResearchDialogs project={project} edit={edit} research={research} />
        {overlay === 'discover' && (
          <Discovery
            {...common}
            initial={project.question}
            allowOnline={!!workspace.settings.allowSearch}
            onSettings={configure}
            retainDiscovery={workflow.discoveryTrail.retain}
            onClose={close}
          />
        )}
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
        {(overlay === 'settings' || workflow.nestedSettings) && (
          <Settings
            initial={workspace.settings}
            apiKey={apiKey}
            workspace={workspace}
            apply={applySettings}
            onClose={workflow.closeSettings}
          />
        )}
      </Suspense>
      <TransferDialog transfer={assistant.transfer} />
      {insert && (
        <Suspense
          fallback={
            <Dialog title="用于文稿" onClose={() => setInsert(undefined)}>
              <span role="status">正在打开文稿…</span>
            </Dialog>
          }
        >
          <InsertDialog
            project={project}
            edit={edit}
            insert={insert}
            apply={apply}
            onClose={() => setInsert(undefined)}
          />
        </Suspense>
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
      {workflow.drops.dropping && <div className="drop">松开以打开文件</div>}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </>
  )
}
