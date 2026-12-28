import { lazy, Suspense } from 'react'
import { Dialog } from '../../shared/ui'
import type { Workspace } from '../../shared/model'
import type { ApplySettings } from './useModelSession'
import type { useWorkflow } from './useWorkflow'
import { workspaceStore as store } from './useWorkspace'
import { ResearchDialogs } from '../research/ResearchDialogs'
import { InsertDialog } from '../writing/InsertDialog'
import { RunPreview } from '../experiments/RunPreview'

const Preferences = lazy(() => import('../preferences/Preferences').then((m) => ({ default: m.Preferences })))
const SearchDialog = lazy(() => import('../search/SearchDialog').then((m) => ({ default: m.SearchDialog })))
const ProjectDialog = lazy(() =>
  import('../workspace/WorkspaceDialogs').then((m) => ({ default: m.ProjectDialog })),
)
const TemporaryReader = lazy(() =>
  import('../preview/TemporaryReader').then((m) => ({ default: m.TemporaryReader })),
)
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
            workspace={workspace}
            initial={workflow.dropped}
            onClose={close}
            blocked={files.busy || !!assistant.running}
          />
        )}
        {overlay === 'capture' && (
          <CaptureDialog
            {...common}
            enabled={!!workspace.desktopShortcut}
            onClose={close}
            onNote={note}
            onPage={(web) => note(web.quote, undefined, false, web)}
          />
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
      {files.dropping && (
        <div className="drop">
          {workflow.starter ? '单份 PDF 临时打开，多份导入当前项目' : '将 PDF 导入「' + project.name + '」'}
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
