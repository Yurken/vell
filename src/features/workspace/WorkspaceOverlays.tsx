import type { Workspace } from '../../shared/model'
import { Preferences } from '../preferences/Preferences'
import type { ApplySettings } from './useModelSession'
import type { useWorkflow } from './useWorkflow'
import { workspaceStore as store } from './useWorkspace'
import { SearchDialog } from '../search/SearchDialog'
import { ProjectDialog } from '../workspace/WorkspaceDialogs'
import { TemporaryReader } from '../preview/TemporaryReader'
import { CaptureDialog } from '../workspace/CaptureDialog'
import { BackupDialog } from '../backup/BackupDialog'
import { ResearchDialogs } from '../research/ResearchDialogs'
import { GlobalLibrary } from '../workspace/GlobalLibrary'
import { Settings } from '../assistant/Settings'
import { InsertDialog } from '../writing/InsertDialog'
import { RunPreview } from '../experiments/RunPreview'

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
