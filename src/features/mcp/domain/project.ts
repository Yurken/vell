import { createProject, uid, type Workspace } from '../../../shared/model'
import { deleteMemory, maxMemoryLength, recallModes, saveMemory, setMemoryPause } from '../../assistant/memories'
import { memoryScopes } from '../../assistant/memoryScope'
import { maxMemorySources, maxSourceQuote } from '../../assistant/memoryOrigin'
import { maxMemoryTriggers, maxTriggerLength, minTriggerLength } from '../../assistant/memoryTriggers'
import { usedName, validSkill } from '../../assistant/skills'
import { followSearch, savedTerm } from '../../library/savedSearches'
import { changeText, restoreVersion, saveVersion } from '../../notes/history'
import { anchorAll, indexNotes } from '../../notes/links'
import { moveToTrash, recoverNote } from '../../notes/recovery'
import { changePremise, maxScope } from '../../notes/premises'
import { linkPlanEvidence } from '../../research/planEvidence'
import { savePlan, setPlanDone } from '../../research/shared'
import { foldedName } from '../../workspace/projectNames'
import { publicAddress } from '../../web/address'
import { newNote } from '../../workspace/shared'
import {
  boundedText,
  check,
  date,
  entries,
  find,
  id,
  integer,
  object,
  option,
  optionalText,
  source,
  text,
  tool,
  verifySource,
  workspaceTool,
  yesNo,
} from './fields'

function projectName(w: Workspace, name: string, ignore?: string) {
  const key = foldedName(name)
  check(
    !w.projects.some((p) => p.id !== ignore && foldedName(p.name) === key),
    '已有同名项目，请使用其他名称',
  )
  return name.trim()
}

const expectedUpdated = integer(0, Number.MAX_SAFE_INTEGER)
const memorySource = {
  noteId: id, runId: id, sourceQuote: text(maxSourceQuote), sourceField: option('text', 'pdf', 'web', 'result'),
}

export const projectTools = [
  workspaceTool(
    'create_project',
    '新建研究项目与首份空白文稿，保留当前项目。',
    { name: text(90), question: optionalText },
    ['name'],
    (w, a) => {
      const p = createProject(projectName(w, a.name))
      p.question = a.question?.trim() ?? ''
      w.projects.unshift(p)
      return { projectId: p.id, draftId: p.draftId }
    },
  ),
  workspaceTool(
    'update_project',
    '修改项目名称或研究问题。',
    { projectId: id, name: text(90), question: optionalText },
    ['projectId'],
    (w, a) => {
      const p = find(w.projects, a.projectId, '项目')
      check(a.name || a.question !== undefined, '请指定要修改的项目字段')
      if (a.name) p.name = projectName(w, a.name, p.id)
      if (a.question !== undefined) p.question = a.question.trim()
      return { projectId: p.id }
    },
  ),
  tool(
    'save_plan',
    '新建或修订研究计划，传 planId 可单独切换完成状态。新建需 text，默认为任务。',
    {
      planId: id,
      text: text(),
      kind: option('假设', '开放问题', '任务', '学习路线'),
      date,
      done: yesNo,
    },
    [],
    (p, a) => {
      const old = a.planId ? find(p.plans, a.planId, '计划') : undefined
      const current = old?.versions[0]
      const body = a.text?.trim() ?? current?.text
      check(body, '请输入计划内容')
      const active = p.planId
      savePlan(
        p,
        { kind: a.kind ?? old?.kind ?? '任务', date: a.date ?? old?.date ?? '' },
        { text: body, created: Date.now(), sources: current?.sources ?? [] },
        a.planId,
      )
      p.planId = active
      const entry = old ?? p.plans![0]
      if (a.done !== undefined) setPlanDone(entry, a.done)
      return { planId: entry.id, done: entry.done }
    },
  ),
  tool(
    'link_plan_evidence',
    '为计划关联 PDF 原文，或修订已关联原文的证据类型，保留历史。',
    {
      planId: id,
      source,
      kind: option('支持', '反例', '参考'),
    },
    ['planId', 'kind', 'source'],
    (p, a) => {
      const plan = find(p.plans, a.planId, '计划')
      verifySource(p, a.source)
      const active = p.planId
      const error = linkPlanEvidence(
        p,
        { projectId: p.id, planId: a.planId, version: plan.versions[0] },
        a.source,
        a.kind,
      )
      check(!error, error || '无法关联证据')
      p.planId = active
      return { planId: plan.id, paperId: a.source.paperId }
    },
  ),
  tool(
    'capture_web',
    '将已读网页的标题、公开网址和原文摘录保存为带出处的笔记。quote 必须是网页原文，可用 text 另写笔记。',
    {title:text(500),url:text(2048),quote:text(40000),authors:text(1000),year:text(20),doi:text(500),text:text(250000)},
    ['title','url','quote'],
    (p,a)=>{
      const url=publicAddress(a.url)
      check(url,'请提供公开网页的 HTTPS 网址')
      const note=newNote(a.text??a.quote)
      note.web={id:'web-'+uid(),title:a.title,url,quote:a.quote,authors:a.authors??'',year:a.year??'',doi:a.doi??'',accessed:new Date().toLocaleDateString('sv-SE')}
      anchorAll(p.notes)
      p.notes.unshift(note)
      anchorAll(p.notes)
      return {noteId:note.id}
    },
  ),
  tool(
    'save_note',
    '保存 Markdown 笔记。新建可附 PDF 原文，传 noteId 修改时保留原始出处、前提与历史。记录定理时以主张原文为 source，再用 vell_set_note_premise 关联前文假设。',
    {
      noteId: id,
      text: text(250000),
      source,
      expectedText: text(250000, true),
    },
    ['text'],
    (p, a) => {
      if (a.noteId) {
        const row = find(p.notes, a.noteId, '笔记')
        check(!a.source, '已有笔记不可改写原始出处')
        check(a.expectedText === undefined || row.text === a.expectedText, '笔记内容已变化，请重新读取')
        changeText(p, row.id, a.text, indexNotes(p.notes), true)
        return { noteId: row.id, modified: row.modified }
      }
      check(a.expectedText === undefined, '请为 expectedText 提供 noteId')
      if (a.source) verifySource(p, a.source)
      const row = newNote(a.text, a.source)
      anchorAll(p.notes)
      p.notes.unshift(row)
      anchorAll(p.notes)
      return { noteId: row.id, modified: row.modified }
    },
  ),
  tool(
    'set_note_premise',
    '为摘录笔记中的定理或主张关联同篇 PDF 的前提假设。先查阅笔记及原文。add 需 source，quote 逐字引用，重复句须传页内 UTF-16 起止位置 start、end。scope 是可选的适用范围说明。edit 修改 scope（空字符串清空），remove 仅解除关联，二者均需传从 1 开始的 premiseNumber 和笔记的 modified 作为 expectedModified。逐次确认，取消则停止。可用 vell_export_note 读出带页码的 Markdown。',
    {
      noteId: id, action: option('add', 'edit', 'remove'), source,
      scope: text(maxScope, true), premiseNumber: integer(), expectedModified: expectedUpdated,
    },
    ['noteId', 'action'],
    (p, args) => changePremise(p, args),
  ),
  tool('snapshot_note', '保存可恢复的笔记版本。', { noteId: id, label: text(120) }, ['noteId'], (p, a) => {
    const version = saveVersion(find(p.notes, a.noteId, '笔记'), a.label)
    return { noteId: a.noteId, versionId: version.id }
  }),
  tool('trash_note', '把笔记移至回收站，可恢复。', { noteId: id }, ['noteId'], (p, a) => {
    check(moveToTrash(p, a.noteId), '笔记不存在或已移除')
    return { noteId: a.noteId }
  }),
  tool(
    'restore_note',
    '省略 versionId 从回收站恢复。提供 versionId 恢复在用笔记的历史版本，先保留当前内容。',
    { noteId: id, versionId: id },
    ['noteId'],
    (p, a) => {
      check(
        a.versionId ? restoreVersion(p, a.noteId, a.versionId) : recoverNote(p, a.noteId),
        '无法恢复该笔记，或版本内容相同',
      )
      return { noteId: a.noteId }
    },
  ),
  tool(
    'save_search',
    '保存项目文献检索词以便后续追踪，不触发网络请求。',
    { query: text(500) },
    ['query'],
    (p, a) => {
      const active = p.activeSearch
      followSearch(p, a.query)
      p.activeSearch = active
      return { query: savedTerm(p, a.query)!.query }
    },
  ),
  tool(
    'save_template',
    '保存项目提示模板。写入后保持停用，需在模板列表中核对并启用。不能修改通用或内置模板。',
    { templateId: id, name: text(80), text: text(64000) },
    ['name', 'text'],
    (p, a) => {
      const old = a.templateId ? find(p.promptTemplates, a.templateId, '项目模板') : undefined
      const item = { id: old?.id ?? uid(), name: a.name.trim(), text: a.text.trim(), disabled: true }
      check(!old?.locked && validSkill(item), '模板已锁定或格式无效')
      check(!usedName(p.promptTemplates ?? [], item), '模板名称已使用')
      if (old) Object.assign(old, item)
      else (p.promptTemplates ??= []).push(item)
      return { templateId: item.id, disabled: true }
    },
  ),
  tool(
    'save_memory',
    '经确认保存当前项目的长期记忆。recall 可选 manual 手动勾选、relevant 相关时使用、always 始终使用。scope 限定自动使用范围，project 为整个项目，其他值对应单个模块，如 write 写作、pdf 阅读、experiments 实验。新建默认手动。修改时将最近查阅的 updated 传给 expectedUpdated，省略的设置保持不变。' +
      '仅当用户明确限定触发短语时，在 relevant 模式传 triggers 数组（1 至 8 项，每项 2 至 80 字，不重复）。问题须包含任一完整短语才能自动使用，仍核对实验编号与范围。更新传完整清单，传 [] 恢复按正文匹配。切换至 manual 或 always 自动清除短语。' +
      '明确要求关联或重新核对时，先读取原记录，再传 noteId 或 runId。用 sourceQuote 逐字摘录唯一的连续原文，限 800 字。编号须含完整前缀和后缀。可用 sourceField 区分同一句所在的笔记正文 text、PDF 摘录 pdf、网页摘录 web，实验只选实测结果 result，不截断数值。仅传编号表示关联整条记录。多份出处改用 sources 数组（1 至 8 项，每项指定 noteId 或 runId 并可附 sourceQuote 和 sourceField）。更新时提交完整清单，省略全部出处参数保留旧关联，任一变化后暂停使用。仅在明确要求解除关联时传 unlinkSource=true。',
    {
      memoryId: id,
      expectedUpdated,
      ...memorySource,
      sources: entries(object(memorySource, []), maxMemorySources),
      unlinkSource: yesNo,
      text: text(maxMemoryLength),
      recall: option(...recallModes),
      triggers: entries(boundedText(minTriggerLength, maxTriggerLength), maxMemoryTriggers, 0),
      scope: option(...memoryScopes),
    },
    ['text'],
    (p, { expectedUpdated, ...a }) => saveMemory(p, { ...a, updated: expectedUpdated }),
  ),
  tool(
    'set_memory_pause',
    '根据用户明确要求，仅在当前会话暂停或恢复一条长期记忆的自动使用。先用 vell_list_memories 核对编号，可将 updated 传给 expectedUpdated 校验版本。paused 为 true 暂停、false 恢复。新对话仍按原设置使用，手动勾选不受影响。',
    { memoryId: id, paused: yesNo, expectedUpdated },
    ['memoryId', 'paused'],
    (p, a) => setMemoryPause(p, a.memoryId, a.paused, a.expectedUpdated),
  ),
  tool(
    'delete_memory',
    '确认后删除当前项目的指定长期记忆。先用 vell_list_memories 核对编号，可将 updated 传给 expectedUpdated 校验版本。',
    { memoryId: id, expectedUpdated },
    ['memoryId'],
    (p, a) => deleteMemory(p, a.memoryId, a.expectedUpdated),
  ),
]
