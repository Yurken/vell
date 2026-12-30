import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { resumable } from '../assistant/checkpoints'
import { useLatest } from '../../shared/useLatest'
import { ownPanel } from '../codex/session'
import { figureModel } from '../reader/guide/request'
import { useProjectSwitch } from './useProjectSwitch'
import { useToolLauncher } from '../tools/useToolLauncher'
import { registerLauncher, type PanelRequest } from '../actions/approval'
import { useCheckTrail } from './useCheckTrail'
import { useNavigation } from './useNavigation'
import { useWorkspaceSearch } from './useWorkspaceSearch'
import { useLayout } from './useLayout'
import { useCapture } from './useCapture'
import { useFileIntake } from '../imports/useFileIntake'
import { usePapers } from './usePapers'
import { workspaceStore as store } from './useWorkspace'
import { useWritingHandoff } from './useWritingHandoff'
import { useCompile } from '../writing/useCompile'
import { useDiscoveryTrail } from './useDiscoveryTrail'
import { useResearch } from '../research/useResearch'
import { useAssistant } from '../assistant/useAssistant'
import { useModelSwitch } from '../assistant/useModelSwitch'
import type { ApplySettings } from './useModelSession'
import report from '../../../docs/vell-research-plan.pdf?url'
import {
  currentDraft,
  currentProject,
  type Prepare,
  paperAt,
  type EditProject,
  type Workspace,
} from '../../shared/model'
export function useWorkflow(
  workspace: Workspace,
  apiKey: string,
  applySettings: ApplySettings,
  popup?: Window,
) {
  const project = currentProject(workspace)
  const projectId = project.id
  const edit: EditProject = useCallback((change) => store.editProject(projectId, change), [projectId])
  const [toast, setToast] = useState('')
  const timer = useRef<number | undefined>(undefined)
  const notify = useCallback((s: string) => {
    window.clearTimeout(timer.current)
    setToast(s)
    timer.current = window.setTimeout(() => setToast(''), 3400)
  }, [])
  const splitPaper = project.papers.find((f) => f.id === project.split?.paperId)
  const split =
    project.view === 'write' && project.split && splitPaper ? { ...splitPaper, ...project.split } : undefined
  const compiler = useCompile(project, currentDraft(project))
  const { close: closePreview } = compiler
  const comparing = project.view === 'write' && compiler.draftId === project.draftId
  useLayoutEffect(() => {
    if (compiler.draftId && !comparing) closePreview()
  }, [compiler.draftId, comparing, closePreview])
  const layout = useLayout(workspace.theme, !!split || comparing, popup, comparing ? closePreview : undefined)
  const { overlay, setOverlay } = layout
  const captureSeed = useCapture(
    !!workspace.desktopShortcut,
    !!workspace.selectionShortcut,
    overlay === 'capture',
    setOverlay,
    notify,
  )
  const { after } = layout
  const afterNavigation = useCallback(() => {
    closePreview()
    after()
  }, [after, closePreview])
  const nav = useNavigation(project, edit, afterNavigation)
  const { go, openSource } = nav
  const checks = useCheckTrail(project, nav.pick)
  const files = usePapers(project, edit, go, notify)
  const { dropped, archive, starter, drops, clearFiles } = useFileIntake(workspace, layout, files, notify)
  const paper = paperAt(project)
  // Model setup can interrupt a task before it is accepted. Keep the source
  // dialog mounted so cancelling setup never discards edits or a selection.
  const [nestedSettings, showSettings] = useState(false)
  useLayoutEffect(() => showSettings(false), [overlay])
  function openSettings(page: 'preferences' | 'settings' | 'mcp' | 'updates') {
    if (project.messages.some((m) => m.busy)) {
      notify('请先停止当前任务，再更改模型设置')
      return
    }
    if (page === 'settings' && (overlay === 'capture' || overlay === 'search')) showSettings(true)
    else setOverlay(page)
  }
  const configure = () => openSettings('settings')
  const preferences = (page: 'settings' | 'mcp' | 'updates') =>
    openSettings(page === 'settings' ? 'preferences' : page)
  const assistant = useAssistant(project, edit, workspace, apiKey, configure, notify)
  const models = useModelSwitch(workspace, apiKey, applySettings, configure, notify)
  const projectSwitch = useProjectSwitch(
    project,
    files.busy || !!assistant.running,
    nav.resume,
    () => setOverlay(undefined),
    notify,
  )
  const workspaceSearch = useWorkspaceSearch(
    workspace,
    files.busy || !!assistant.running,
    (hit) => (hit.category === '项目' ? layout.after() : nav.pick(hit)),
    () => setOverlay('search'),
    nav.closeRun,
    notify,
  )
  const suspendSplit = !!split && !popup
  const showRight = useCallback(() => {
    if (!popup) closePreview()
    if (suspendSplit) nav.suspendSplit()
    layout.showRight()
  }, [suspendSplit, nav, layout, popup, closePreview])
  const openAssistant = useLatest(() => {
    assistant.setMode('assist')
    showRight()
  })
  useLayoutEffect(() => ownPanel(projectId, () => openAssistant.current()), [projectId, openAssistant])
  const prepare: Prepare = (input) =>
    assistant.prepare({
      ...input,
      onAccepted: () => {
        input.onAccepted?.()
        showRight()
      },
    })
  const discoveryTrail = useDiscoveryTrail(project, go)
  const research = useResearch(edit, go, notify, prepare)
  const toolLauncher = useToolLauncher(files.busy || !!assistant.running, layout, checks.controls, go)
  const [actionArchive, setActionArchive] = useState<File>()
  const [panel, queuePanel] = useState<PanelRequest>()
  useLayoutEffect(
    () =>
      registerLauncher((item) => {
        if (item.projectId !== projectId || store.get().data?.active !== projectId)
          throw Error('当前项目已切换。')
        if (panel) throw Error('已有技能等待打开，请先完成当前操作。')
        queuePanel(item)
      }),
    [projectId, panel],
  )
  useLayoutEffect(() => {
    if (!panel) return
    if (panel.id === 'draft-preview') {
      queuePanel(undefined)
      if (
        panel.projectId !== projectId ||
        document.documentElement.dataset.vellLocked ||
        !project.drafts.some((d) => d.id === panel.draftId)
      )
        return
      if (project.view !== 'write' || project.draftId !== panel.draftId)
        nav.resume({ tab: 'write', draftId: panel.draftId })
      compiler.show(panel.draftId, panel.proof)
      return
    }
    if (toolLauncher.blocked) return
    if (panel.id === 'app-update' && overlay && !['preferences', 'mcp', 'updates'].includes(overlay)) return
    queuePanel(undefined)
    if (panel.projectId !== projectId || document.documentElement.dataset.vellLocked) return
    if (panel.id === 'app-update') {
      setOverlay('updates')
      return
    }
    if (panel.id === 'resume-task') {
      const message = project.messages.find((m) => m.id === panel.messageId)
      if (!message || !resumable(project, message)) return notify('任务已变化，请重新选择。')
      assistant.retry(message)
      showRight()
      return
    }
    setActionArchive(panel.file)
    toolLauncher.launch(panel.id)
  }, [
    panel,
    toolLauncher,
    projectId,
    project,
    assistant,
    notify,
    showRight,
    setOverlay,
    overlay,
    compiler,
    nav,
  ])
  const writing = useWritingHandoff({ project, edit, nav, layout, assistant, notify })
  const scroll = useRef<HTMLDivElement>(null)
  const view = project.view
  const top = project.scrolls[view] ?? 0
  const previous = useRef<string>('')
  const scrollKey = view + '-' + nav.historyKey
  useLayoutEffect(() => {
    if (scroll.current && previous.current !== scrollKey) scroll.current.scrollTop = top
    previous.current = scrollKey
  }, [scrollKey, top])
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
  const common = {
    checks: checks.controls,
    project,
    edit,
    go,
    openSource,
    notify,
    openRun: nav.openRun,
    prepare,
    pick: nav.pick,
    record: research.record,
    discover: research.discover,
    submitted: nav.submitted,
    submittedBlockId: nav.submittedBlockId,
    closeSubmitted: nav.closeSubmitted,
  }
  const close = () => {
    setActionArchive(undefined)
    clearFiles()
    setOverlay(undefined)
  }
  return {
    actionArchive,
    nestedSettings,
    closeSettings: nestedSettings ? () => showSettings(false) : close,
    compiler,
    comparing,
    common,
    toolLauncher,
    ...writing,
    figureModel: figureModel(workspace.settings, apiKey, configure),
    translationModel: { settings: workspace.settings, apiKey, configure, blocked: !!assistant.running },
    captureSeed,
    dropped,
    archive,
    drops,
    starter,
    close,
    project,
    edit,
    layout,
    overlay,
    setOverlay,
    discoveryTrail,
    nav: { ...nav, searchReturn: discoveryTrail.back ?? workspaceSearch.back, checkReturn: checks.back },
    workspaceSearch,
    projectSwitch,
    go,
    openSource,
    files,
    paper,
    configure,
    preferences,
    assistant,
    models,
    split,
    showRight,
    prepare,
    research,
    scroll,
    view,
    top,
    example,
    toast,
  }
}
