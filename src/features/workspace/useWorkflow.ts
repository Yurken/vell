import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useProjectSwitch } from './useProjectSwitch'
import { useCheckTrail } from './useCheckTrail'
import { useNavigation } from './useNavigation'
import { useWorkspaceSearch } from './useWorkspaceSearch'
import { useLayout } from './useLayout'
import { useCapture } from './useCapture'
import { isStarter } from '../preview/retain'
import { useDrops } from '../imports/useDrops'
import { usePapers } from './usePapers'
import { workspaceStore as store } from './useWorkspace'
import { newNote } from './shared'
import { useResearch } from '../research/useResearch'
import { type WebExcerpt, type Prepare } from '../../shared/model'
import { useAssistant } from '../assistant/useAssistant'
import { applyInsert, type Insert } from '../writing/shared'
import report from '../../../docs/vell-research-plan.pdf?url'
import {
  currentProject,
  currentDraft,
  paperAt,
  type EditProject,
  type Source,
  type Workspace,
  type Run,
  type Attachment,
} from '../../shared/model'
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
  const starter = isStarter(workspace)
  const files = usePapers(project, edit, go, notify)
  const drops = useDrops({
    disabled: files.busy || !!overlay,
    notify,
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
    assistant.prepare(input)
    showRight()
  }
  const research = useResearch(edit, go, notify, prepare)
  const [insert, setInsert] = useState<Insert>()
  const scroll = useRef<HTMLDivElement>(null)
  const view = project.view
  const top = project.scrolls[view] ?? 0
  const previous = useRef<string>('')
  const scrollKey = view + '-' + nav.historyKey
  useLayoutEffect(() => {
    if (scroll.current && previous.current !== scrollKey) scroll.current.scrollTop = top
    previous.current = scrollKey
  }, [scrollKey, top])
  function note(text = '', source?: Source, stay = false, web?: WebExcerpt) {
    const added = newNote(text, source)
    if (web) added.web = web
    edit((p) => {
      p.notes.unshift(added)
      p.noteId = added.id
      p.noteFilter = ''
    })
    if (stay) {
      assistant.setMode('notes')
      layout.showRight()
      notify('已存为笔记')
    } else go('notes')
  }
  const onQuote = (source: Source, text?: string) => setInsert({ source, text: text ?? source.quote })
  const apply = (item: Insert, after: string) => {
    let accepted = false
    edit((p) => {
      accepted = applyInsert(p, item, after)
    })
    if (!accepted) {
      notify('目标已改变，请重新选择')
      return
    }
    setInsert(undefined)
    if (item.run && item.attachTo) {
      nav.pick({
        tab: 'write',
        draftId: item.draftId ?? project.draftId,
        passage: { blockId: item.attachTo.id, offset: 0, length: 0 },
        fromRunId: item.run.id,
        category: '文稿',
        title: item.attachTo.text,
      })
      return
    }
    const block = currentDraft(currentProject(store.get().data!)).cursor!.blockId
    go('write')
    if (!item.fromAnswer) assistant.setMode('sources')
    requestAnimationFrame(() => {
      const el = document.getElementById(block)
      if (item.attachTo) el?.querySelector('textarea')?.focus({ preventScroll: true })
      el?.scrollIntoView({ block: 'center' })
    })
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
  const onInsertRun = (run: Run, image?: Attachment) =>
    setInsert({ text: image ? image.name.replace(/\.png$/i, '') : run.result, run, image })
  const close = () => {
    drop(undefined)
    setOverlay(undefined)
  }
  return {
    common,
    onInsertRun,
    captureSeed,
    dropped,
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
  }
}
