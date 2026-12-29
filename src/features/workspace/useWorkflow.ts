import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useProjectSwitch } from './useProjectSwitch'
import { useToolLauncher } from '../tools/useToolLauncher'
import { useCheckTrail } from './useCheckTrail'
import { useNavigation } from './useNavigation'
import { useWorkspaceSearch } from './useWorkspaceSearch'
import { useLayout } from './useLayout'
import { useCapture } from './useCapture'
import { isStarter } from '../preview/retain'
import { useDrops } from '../imports/useDrops'
import { usePapers } from './usePapers'
import { workspaceStore as store } from './useWorkspace'
import { useWritingHandoff } from './useWritingHandoff'
import { useResearch } from '../research/useResearch'
import { useAssistant } from '../assistant/useAssistant'
import report from '../../../docs/vell-research-plan.pdf?url'
import { currentProject, type Prepare, paperAt, type EditProject, type Workspace } from '../../shared/model'
export function useWorkflow(workspace: Workspace, apiKey: string) {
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
  const layout = useLayout(workspace.theme)
  const { overlay, setOverlay } = layout
  const captureSeed = useCapture(
    !!workspace.desktopShortcut,
    !!workspace.selectionShortcut,
    overlay === 'capture',
    setOverlay,
    notify,
  )
  const nav = useNavigation(project, edit, layout.after)
  const { go, openSource } = nav
  const checks = useCheckTrail(project, nav.pick)
  const [dropped, drop] = useState<File | string>()
  const [archive, setArchive] = useState<File | string>()
  const starter = isStarter(workspace)
  const files = usePapers(project, edit, go, notify)
  const drops = useDrops({
    disabled: files.busy || !!overlay,
    notify,
    backup: (file) => {
      if (project.messages.some((m) => m.busy)) return notify('请先停止当前任务，再恢复副本。')
      setArchive(file)
      setOverlay('backup')
    },
    pdf: (items) => {
      if (starter && items.length === 1) {
        drop(items[0])
        setOverlay('temporary')
        return
      }
      return files.importFiles(items)
    },
  })
  const paper = paperAt(project)
  const [pageText, setText] = useState<{ key: string; text: string }>()
  const key = paper?.id + ':' + paper?.page
  function openSettings(page: 'preferences' | 'settings') {
    if (project.messages.some((m) => m.busy)) {
      notify('请先停止当前任务，再更改模型设置')
      return
    }
    setOverlay(page)
  }
  const configure = () => openSettings('settings')
  const preferences = () => openSettings('preferences')
  const assistant = useAssistant(
    project,
    edit,
    workspace.settings,
    apiKey,
    pageText?.key === key ? pageText.text : '',
    configure,
    notify,
  )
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
    (hit) => (hit.tab === 'home' ? layout.after() : nav.pick(hit)),
    () => setOverlay('search'),
    nav.closeRun,
    notify,
  )
  const splitPaper = project.papers.find((f) => f.id === project.split?.paperId)
  const split =
    project.view === 'write' && project.split && splitPaper ? { ...splitPaper, ...project.split } : undefined
  const showRight = () => {
    if (split) nav.suspendSplit()
    layout.showRight()
  }
  const prepare: Prepare = (input) => {
    if (input.onAccepted) {
      assistant.prepare({
        ...input,
        onAccepted: () => {
          input.onAccepted?.()
          showRight()
        },
      })
    } else {
      assistant.prepare(input)
      showRight()
    }
  }
  const research = useResearch(edit, go, notify, prepare)
  const toolLauncher = useToolLauncher(files.busy || !!assistant.running, layout, checks.controls, () =>
    research.discover(project.question),
  )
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
    drop(undefined)
    setArchive(undefined)
    setOverlay(undefined)
  }
  return {
    common,
    toolLauncher,
    ...writing,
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
    nav: { ...nav, searchReturn: workspaceSearch.back, checkReturn: checks.back },
    workspaceSearch,
    projectSwitch,
    go,
    openSource,
    files,
    paper,
    key,
    setText,
    configure,
    preferences,
    assistant,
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
