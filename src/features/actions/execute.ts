import { citationReview } from './citationReview'
import { premiseReview } from './premiseReview'
import { isMemoryWrite, memoryRetry, memoryReview, memoryRevision } from '../assistant/memories'
import { memoryModule, scopeName } from '../assistant/memoryScope'
import { operationKey, type Receipt } from '../assistant/checkpoints'
import type { Project, Source, Workspace } from '../../shared/model'
import { object, type Args } from '../mcp/access'
import { open, targetNoteSource, targetTexFile } from '../mcp/navigation'
import { writeTools } from '../mcp/domain'
import { checkSource, checkStudyRange, pages } from '../mcp/papers'
import { needsHybridAccess, projectTool } from '../assistant/projectTools'
import type { CaptureHistory } from '../assistant/historySources'
import type { WorkspaceStore } from '../workspace/store'
import { type Ask, type Decision, askOnce } from './approval'
import { TaskAliases } from './aliases'
import { memoryReads } from './memoryReads'
import { requestTurnMemories } from './turnMemories'
import { displayFields, listActions, parseAction, titleOf } from './catalog'
import { type DesktopTool, desktopTools, executeDesktop, localAnalysis } from './desktop'
import { bounded, collection, protectedCollections, readAction } from './reads'
import { gitToolRequest } from '../git/tools'
import { codexRequest } from '../codex/tool'
import { requestDrawing, replaySummary, type PreparedDrawing } from './drawings'
import { saveDrawing } from '../mcp/domain/visuals'
import { mindStream, requestMindChange, prepareMindChange, saveMindChange, type MindChange } from './mindMaps'
import { drawingStream } from './streamDiagram'

function fileFrom(decision: Decision) {
  return typeof decision === 'boolean' ||
    'switchModel' in decision ||
    'images' in decision ||
    'drawing' in decision
    ? undefined
    : decision
}

function switchModel(decision: Decision, shared?: () => boolean) {
  if (typeof decision !== 'object' || !('switchModel' in decision)) throw Error('请在 Vell 选择目标模型。')
  return decision.switchModel(shared)
}

// Pass only resolved fields into the same validators used by the MCP service.
// The action result must refer to the actual committed record, not a preview ID.
async function validateTarget(p: Project, name: string, a: Args) {
  if (object(a.source)) {
    const source = await checkSource(p, a.source as Source, name)
    if (source) a.source = source
  }
  if (name === 'vell_add_study') await checkStudyRange(p, a)
  if (name === 'vell_open' && a.view === 'pdf' && a.page && !a.noteId) await pages(p, a)
}

function canUse(w: Workspace | null, p: Project) {
  return w && w.active === p.id && w.projects.find((x) => x.id === p.id && x.sessionId === p.sessionId)
}

function checkSearch(w: Workspace, name: string, a: Args) {
  if (name === 'vell_search_online' && a.service === 'crossref' && !w.settings.allowSearch)
    throw Error('当前未允许 Crossref 检索。')
}

export function actionSession(
  store: WorkspaceStore,
  initial: Project,
  taskId: string,
  signal: AbortSignal,
  ask: Ask = askOnce,
  capture?: CaptureHistory,
) {
  const ids = new TaskAliases(initial)
  const origins = memoryReads(ids)
  // Persistent receipts prevent duplicate edits. Only this live request's
  // approved results authorize returning memory settings on a retry.
  const memoryResults = new Map<string, string>()
  let snapshot = initial
  const denied = new Set<string>()
  let userDrawing = false
  const createdDiagrams = new Set<string>()
  const stream = drawingStream()
  let stoppedMind = false
  const streamMind = mindStream(() => {
    stoppedMind = true
  })
  function current() {
    signal.throwIfAborted()
    const { data, status } = store.get()
    const project = canUse(data, initial)
    if (
      !data ||
      !project ||
      data.settings.tools === false ||
      !project.messages.some((m) => m.id === taskId && m.sessionId === initial.sessionId && m.busy) ||
      (typeof document !== 'undefined' && document.documentElement.dataset.vellLocked)
    )
      throw Error('任务已结束或授权范围已变化。')
    if (status === 'error' || status === 'conflict') throw Error('请先处理工作区保存问题。')
    return { data, project }
  }
  async function read(name: string, args: Args) {
    if (!needsHybridAccess(name, args)) {
      const target = snapshot
      let rememberOrigin: (() => void) | undefined
      const response = await projectTool(target, name, args, signal, ids.alias, { guard: current }, (row, fields) => {
        rememberOrigin = () => origins.record(target, row, fields)
      })
      current()
      capture?.(target, response.result, ids)
      rememberOrigin?.()
      return response
    }
    if (denied.has('hybrid')) throw Error('用户已取消混合检索，本轮请勿再次请求。')
    const start = current().project
    const target = snapshot
    if (target !== start) {
      const { sameSearchRecords } = await import('../search/toolRecords')
      if (!sameSearchRecords(target, start)) throw Error('本轮开始后资料已更改，请重新检索。')
    }
    const guard = () => {
      const live = current().project
      if (
        snapshot !== target ||
        live.notes !== start.notes ||
        live.papers !== start.papers ||
        live.drafts !== start.drafts ||
        live.runs !== start.runs ||
        live.plans !== start.plans ||
        live.submissions !== start.submissions ||
        live.mindMaps !== start.mindMaps ||
        live.name !== start.name ||
        live.question !== start.question
      )
        throw Error('混合检索期间项目资料已变化，请重新检索。')
    }
    const response = await projectTool(target, name, args, signal, ids.alias, {
      ids,
      origin: 'Vell 助手',
      project: target,
      ask,
      guard,
      signal,
    })
    guard()
    if (object(response.result) && response.result.status === 'cancelled') denied.add('hybrid')
    capture?.(target, response.result, ids)
    return response
  }

  async function execute(input: Args) {
    const { spec, args } = parseAction(input)
    const name = spec.name
    const { data, project } = current()
    if (name === 'vell_search' && (args.mode === 'hybrid' || args.mode === 'auto' || args.mode === undefined)) {
      const { label, result } = await read('search_project', args)
      current()
      return { label, result: bounded(result), privateRead: false }
    }
    if (name === 'vell_search' && args.kind !== undefined) throw Error('kind 仅用于智能或混合检索。')
    const continuation = name === 'vell_stream_diagram' && Number(args.part) > 1
    if (userDrawing && !continuation && (name.endsWith('_diagram') || name === 'vell_export_visual'))
      throw Error('用户已接管或取消绘制，本轮已停止自动绘图和导出。')
    checkSearch(data, name, args)
    const writer = writeTools.find((t) => t.name === name)
    const desktop = desktopTools.find((t) => t.name === name)
    const upload = name === 'vell_import_pdf'
    const write = !!writer || upload || name === 'vell_open' || name === 'vell_trace_diagram'
    const privateRead = name === 'vell_read_temporary' || protectedCollections.has(collection(name, args))
    const matching = name === 'vell_list_memories' && args.forQuestion !== undefined
    if (matching && args.reviewOnly) throw Error('请分别查询待核对记忆和本轮匹配记忆。')
    if (matching && !String(args.forQuestion).trim()) throw Error('请提供要匹配的任务说明。')
    const title = titleOf(spec)
    const drawing = name.endsWith('_diagram')
    const mind = name.endsWith('_mindmap')
    // Let the next batch collect its cancellation result, but prevent fallback
    // to another writer if the user stopped while the model was still planning.
    if (mind && stoppedMind && !(name === 'vell_stream_mindmap' && Number(args.part) > 1))
      throw Error('用户已取消本轮导图绘制。')
    let review: (ReturnType<typeof citationReview> & { button?: string }) | undefined
    let planned: MindChange | undefined
    let prepared: PreparedDrawing | undefined
    const guarded = write || privateRead || !!(desktop && !localAnalysis.has(name))
    const guard = () => {
      const latest = current()
      if (guarded && !drawing) ids.verify(args, latest.project)
      if (collection(name, args) === 'memories' && memoryModule(snapshot.view) !== memoryModule(latest.project.view))
        throw Error('当前模块已切换，请重新匹配记忆。')
      if (
        (collection(name, args) === 'memories' || isMemoryWrite(name)) &&
        memoryRevision(snapshot) !== memoryRevision(latest.project)
      )
        throw Error('项目记忆已更改，请重新查阅后再操作。')
      if (
        name === 'vell_update_project' &&
        (latest.project.name !== snapshot.name || latest.project.question !== snapshot.question)
      )
        throw Error('项目名称或研究问题已变化，请重新操作。')
      if (
        (name === 'vell_export_word' || name === 'vell_generate_slides' || name === 'vell_compile_draft') &&
        !args.sections &&
        latest.project !== project &&
        latest.project.drafts !== project.drafts &&
        JSON.stringify(project.drafts) !== JSON.stringify(latest.project.drafts)
      )
        throw Error('文稿已变化，请重新核对。')
      checkSearch(latest.data, name, args)
      return latest
    }
    // Stopping and switching away both close the chat. A refusal of either
    // must also block the other, while leaving unrelated actions available.
    const denialKey =
      name === 'vell_codex' ? name + '/' + (args.action === 'useVell' ? 'stop' : args.action) : name
    if (denied.has(denialKey)) throw Error('用户已取消该操作，本轮请勿再次请求。')
    if (name === 'vell_turn_memories') {
      const result = await requestTurnMemories(snapshot, args, {
        current: () => current().project,
        ask,
        signal,
        origin: 'Vell 助手',
        ref: (id) => ids.ref('memory', id),
      })
      current()
      const cancelled = 'status' in result
      if (cancelled) denied.add(name)
      return { label: (cancelled ? '已取消 · ' : '') + title, result: bounded(result), privateRead: !cancelled }
    }
    const resolved: Args = write || desktop ? ids.arguments(args) : {}
    // Drawing jobs verify their current checkpoint at commit. A handoff
    // deliberately changes that checkpoint while the same call is in flight.
    if (drawing) ids.verify(args, project)
    if (name !== 'vell_create_project') resolved.projectId = initial.id
    if (name === 'vell_stream_mindmap') {
      const result = await streamMind(resolved, { store, project, signal, ask, guard, origin: 'Vell 助手' })
      if (result.status === 'saved') {
        snapshot = current().project
        ids.sync(snapshot)
      }
      return { label: title, result: ids.result(result) }
    }
    if (name === 'vell_stream_diagram') {
      const result = await stream(resolved, {
        store,
        project,
        signal,
        ask,
        guard,
        origin: 'Vell 助手',
        stopped: () => {
          userDrawing = true
        },
      })
      if (
        result.status === 'cancelled' ||
        (object(result.drawing) && result.drawing.outcome === 'taken_over')
      )
        userDrawing = true
      if (result.status === 'saved') {
        if (typeof result.plotId === 'string') createdDiagrams.add(result.plotId)
        snapshot = current().project
        ids.sync(snapshot)
      }
      return { label: title, result: ids.result(result) }
    }
    if (desktop?.git || name === 'vell_codex') {
      const result = desktop?.git
        ? await gitToolRequest(project, desktop, resolved, 'Vell 助手', guard, ask, signal)
        : await codexRequest(store, project, resolved, 'Vell 助手', guard, ask, signal)
      current()
      if (result.status === 'cancelled') denied.add(denialKey)
      return { label: title, result: bounded(result), privateRead: true }
    }
    const track =
      write ||
      [
        'vell_export_visual',
        'vell_export_word',
        'vell_export_package',
        'vell_generate_slides',
        'vell_create_backup',
      ].includes(name)
    // A different cursor count or speed cannot turn a retry into a new write.
    const key = track
      ? await operationKey(
          name,
          drawing || mind
            ? Object.fromEntries(Object.entries(resolved).filter(([k]) => k !== 'speed' && k !== 'cursors'))
            : resolved,
        )
      : ''
    const receipt = (p: Project, status: Receipt['status'], result?: unknown) => {
      if (!track) return
      const m = p.messages.find((m) => m.id === taskId && m.busy)
      if (!m) throw Error('任务已结束。')
      if (status !== 'cancelled') m.excludeFromHistory = true
      const list = (m.receipts ??= [])
      let row = list.find((r) => r.key === key)
      if (!row) {
        row = { action: name, label: title, key, time: Date.now(), status }
        list.push(row)
      }
      row.status = status
      if (object(result)) {
        const ref = Object.entries(result).find(
          ([k, v]) => k.endsWith('Id') && k !== 'projectId' && typeof v === 'string',
        )
        if (ref) row.target = { field: ref[0], id: String(ref[1]) }
      }
    }
    async function record(status: Receipt['status']) {
      if (!track) return
      store.editProject(project.id, (p) => receipt(p, status))
      if (!(await store.flush())) throw Error('本地操作记录尚未保存，请核对项目后继续。')
    }
    if (track) {
      const previous = current()
        .project.messages.find((m) => m.id === taskId)
        ?.receipts?.find((r) => r.key === key)
      if (previous?.status === 'cancelled') throw Error('用户已取消该操作，请勿重试。')
      if (previous && previous.status !== 'saved') throw Error('上次操作的结果需要核实，请勿重复执行。')
      const repeatMemory = previous && (name === 'vell_save_memory' || name === 'vell_set_memory_pause')
      const saved = repeatMemory ? memoryRetry(guard().project, previous.target?.id, resolved) : undefined
      if (previous && (!repeatMemory || saved)) {
        const ref = previous.target
        const aliases = ref ? (ids.result({ [ref.field]: ref.id }) as Args) : {}
        return {
          label: title + ' · 已跳过重复写入',
          result: {
            ...aliases,
            ...(saved && memoryResults.get(key) === JSON.stringify(saved) && (ids.result(saved) as Args)),
            status: 'already_saved',
            message: '此前已保存，本次未重复执行。继续编辑前请查阅当前版本。',
          },
        }
      }
    }
    if (name === 'vell_save_memory') origins.check(project, args)
    if (name === 'vell_open') {
      targetTexFile(project, resolved)
      review = targetNoteSource(project, resolved)?.review
    }
    if (write) await validateTarget(project, name, resolved)
    if (name === 'vell_list_memories' && args.reviewOnly)
      review = {
        fields: displayFields(args, ids),
        description: '仅发送本页待核对的记忆、当前模块的分歧指标及选段位置。不会修改记忆或附带原记录正文。',
      }
    if (matching)
      review = {
        fields: [['当前模块', scopeName(memoryModule(snapshot.view))], ...displayFields(args, ids)],
        description: '只发送本页匹配的已启用记忆，供模型本轮参考。手动、暂停和待核对的记忆不会发送。',
      }
    if (writer && mind) planned = prepareMindChange(data, project, writer, resolved)
    else if (writer && !drawing) {
      // Parse and preflight without publishing a change or touching other projects.
      const copy = {
        ...data,
        projects: data.projects.map((x) => (x.id === project.id ? structuredClone(x) : x)),
      }
      const output = writer.apply(copy, resolved)
      if (name === 'vell_insert_tex_citation')
        review = citationReview(project, copy.projects.find((p) => p.id === project.id)!, resolved, output)
      else if (name === 'vell_set_note_premise') review = premiseReview(project, resolved)
      else if (isMemoryWrite(name)) review = memoryReview(project, resolved)
    }
    guard()
    let file: File | undefined
    if (guarded) {
      if (drawing)
        prepared = await requestDrawing({
          store,
          project,
          name,
          args: resolved,
          title,
          signal,
          ask,
          guard,
          createdHere: createdDiagrams.has(String(resolved.plotId)),
        })
      const decision = drawing
        ? !!prepared
        : planned
          ? await requestMindChange(
              { store, project, signal, guard, ask, origin: 'Vell 助手' },
              planned,
              resolved.speed,
            )
          : await ask(
              {
                projectId: project.id,
                project: project.name,
                origin: 'Vell 助手',
                title,
                ...(review ?? {
                  fields: displayFields(args, ids),
                  description:
                    privateRead && !desktop
                      ? '将所选范围内的记录发送给当前模型。仅允许本轮使用。'
                      : spec.description,
                }),
                accept: upload ? '.pdf' : desktop?.accept,
                chooseModel: name === 'vell_switch_model',
                destructive:
                  /trash|restore/.test(name) ||
                  name === 'vell_delete_memory' ||
                  (name === 'vell_set_note_premise' && args.action === 'remove') ||
                  (name === 'vell_set_line_translation' && args.action === 'delete') ||
                  (Array.isArray(args.changes) && args.changes.some((c) => c.remove)),
                button:
                  review?.button ??
                  desktop?.button ??
                  (privateRead
                    ? '允许本次查阅'
                    : upload
                      ? '确认导入'
                      : name === 'vell_open'
                        ? '打开'
                        : '确认执行'),
              },
              signal,
            )
      if (!decision) {
        if (mind) stoppedMind = true
        if (drawing) userDrawing = true
        denied.add(name)
        await record('cancelled')
        return {
          label: '已取消 · ' + title,
          result: { status: 'cancelled', message: '用户已取消，请勿重试。' },
        }
      }
      guard()
      if (name === 'vell_open' && resolved.noteId) {
        await pages(project, resolved)
        guard()
      }
      if (prepared?.job.replay) return { label: title, result: replaySummary(prepared) }
      if (name === 'vell_switch_model') return { label: title, result: switchModel(decision) }
      file = fileFrom(decision)
      if (track) {
        await record('pending')
        guard()
      }
    }
    let output: unknown
    let sources: Source[] | undefined
    if (desktop && !prepared) {
      const result = await executeDesktop(store, desktop, data, project, resolved, file, guard, signal)
      if (typeof result === 'function') guard()
      output = ids.result(typeof result === 'function' ? result() : result)
      if (name === 'vell_summarize_metrics')
        capture?.(project, null, ids, [{ kind: 'metrics', id: 'all' }])
      if (name === 'vell_list_visuals') capture?.(project, output, ids)
      if (track) {
        const status = object(output) ? output.status : undefined
        await record(
          status === 'saved' || status === 'cancelled' || status === 'interactive' || status === 'opened'
            ? status
            : 'unknown',
        )
      }
    } else if (write) {
      let pdf: Awaited<ReturnType<typeof import('../workspace/original').importOne>> | undefined
      if (upload) {
        if (!file || !/^.+\.pdf$/i.test(file.name)) throw Error('请选择 PDF 文件。')
        const { importOne } = await import('../workspace/original')
        guard()
        pdf = await importOne(file)
      }
      const { createPaper } = await import('../workspace/shared')
      const { restorePaper } = await import('../library/removal')
      guard()
      store.edit((w) => {
        const p = canUse(w, initial)
        if (!p) throw Error('项目已切换。')
        if (pdf) {
          if (!p.papers.some((f) => f.id === pdf!.id) && !restorePaper(p, pdf.id))
            p.papers.unshift(createPaper(pdf.id, pdf.name, pdf.size))
          output = { paperId: pdf.id }
        } else if (name === 'vell_open') {
          const opened = open(w, p, resolved, taskId)
          // The workspace tab stores the original file's ID. Only the task's
          // alias may be returned to the assistant.
          output = resolved.view === 'pdf' ? { ...opened, view: 'pdf', paperId: resolved.paperId } : opened
        } else {
          output = planned
            ? saveMindChange(p, planned)
            : prepared
              ? saveDrawing(p, prepared.job, prepared.result)
              : writer!.apply(w, resolved)
          if (name === 'vell_add_study' && object(output)) {
            const study = p.papers
              .find((f) => f.id === resolved.paperId)
              ?.studies?.find((s) => s.id === (output as Args).studyId)
            if (study) study.model = data.settings.model
          }
        }
        // Save the effect and receipt in the same project snapshot.
        receipt(p, name === 'vell_open' ? 'opened' : 'saved', output)
      })
      const committed = current().project
      if (!(await store.flush())) {
        // The in-memory edit may still be visible after a storage conflict.
        store.editProject(project.id, (p) => receipt(p, 'unknown'))
        throw Error('本地更改尚未保存，请在 Vell 核对，勿重复提交。')
      }
      snapshot = committed
      if (prepared?.result.outcome === 'taken_over') userDrawing = true
      if (prepared && !resolved.plotId) createdDiagrams.add(prepared.job.target.id)
      ids.sync(snapshot)
      if (object(output) && (name === 'vell_save_memory' || name === 'vell_set_memory_pause'))
        memoryResults.set(key, JSON.stringify({ ...output, projectId: undefined, memoryId: undefined, unchanged: undefined }))
      const record = ids.result(output) as Args
      if (record.status !== undefined) record.recordStatus = record.status
      output = { ...record, status: name === 'vell_open' ? 'opened' : 'saved' }
      if (object(resolved.source)) sources = [resolved.source as Source]
    } else {
      const target = snapshot
      output = await readAction(name, args, target, ids, signal, capture)
      if (name === 'vell_search') capture?.(target, output, ids)
      if (name === 'vell_read_pdf') {
        const paperId = ids.resolve(args.paperId, ['paper'])
        sources = (output as { pages: { page: number }[] }).pages.map(({ page }) => ({
          paperId,
          page,
          quote: '',
        }))
      }
    }
    current()
    const cancelled = object(output) && output.status === 'cancelled'
    if (cancelled) denied.add(name)
    return { label: (cancelled ? '已取消 · ' : '') + title, result: bounded(output), sources, privateRead }
  }
  return {
    execute,
    read,
  }
}

export { listActions }

// External MCP clients may only request an interactive action for the currently
// shared, active project. The local user, never the caller, chooses a file.
export async function desktopRequest(
  store: WorkspaceStore,
  p: Project,
  spec: DesktopTool,
  args: Args,
  active: () => boolean,
  ask: Ask = askOnce,
) {
  const switching = spec.name === 'vell_switch_model'
  const task = p.messages.find((m) => m.busy)
  const guard = () => {
    const { data, status } = store.get()
    const current = canUse(data, p)
    // Streaming edits replace the project snapshot. Only a next-turn model
    // selection may span those edits, and only within the same active task.
    const valid = task
      ? switching && current && current.messages.some((m) => m.busy && m.id === task.id)
      : current === p
    if (
      !active() ||
      (typeof document !== 'undefined' && document.documentElement.dataset.vellLocked) ||
      !data ||
      !valid ||
      status === 'error' ||
      status === 'conflict'
    )
      throw Error('请先在 Vell 打开授权项目并结束当前任务。')
    checkSearch(data, spec.name, args)
    return data
  }
  guard()
  if (spec.name === 'vell_codex')
    return codexRequest(store, p, args, '外部 MCP 客户端', guard, ask, new AbortController().signal)
  if (spec.git)
    return gitToolRequest(p, spec, args, '外部 MCP 客户端', guard, ask, new AbortController().signal)
  const decision = await ask(
    {
      projectId: p.id,
      project: p.name,
      origin: '外部 MCP 客户端',
      title: spec.title,
      description: spec.description,
      fields: displayFields(args),
      accept: spec.accept,
      chooseModel: switching,
      button: spec.button,
    },
    new AbortController().signal,
  )
  if (!decision) return { status: 'cancelled' }
  const data = guard()
  if (switching) return switchModel(decision, active)
  const result = await executeDesktop(store, spec, data, p, args, fileFrom(decision), guard)
  guard()
  return typeof result === 'function' ? result() : result
}
