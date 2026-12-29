import { createProject, uid, type Workspace } from '../../../shared/model'
import { usedName, validSkill } from '../../assistant/skills'
import { followSearch, savedTerm } from '../../library/savedSearches'
import { changeText, restoreVersion, saveVersion } from '../../notes/history'
import { anchorAll, indexNotes } from '../../notes/links'
import { moveToTrash, recoverNote } from '../../notes/recovery'
import { linkPlanEvidence } from '../../research/planEvidence'
import { savePlan, setPlanDone } from '../../research/shared'
import { foldedName } from '../../workspace/projectNames'
import { publicAddress } from '../../web/address'
import { newNote } from '../../workspace/shared'
import {
  check,
  date,
  find,
  id,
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
    '保存 Markdown 笔记。新建可附 PDF 原文，传 noteId 修改时保留原始出处与历史。',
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
    '新建或更新项目记忆，使用前仍需在助手中勾选。',
    { memoryId: id, text: text(10000) },
    ['text'],
    (p, a) => {
      const old = a.memoryId ? find(p.assistantMemories, a.memoryId, '项目记忆') : undefined
      const memory = old ?? { id: uid(), text: '', updated: 0 }
      memory.text = a.text.trim()
      memory.updated = Date.now()
      if (!old) (p.assistantMemories ??= []).push(memory)
      return { memoryId: memory.id }
    },
  ),
]
