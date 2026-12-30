import { uid } from '../../../shared/model'
import { cleanDoi } from '../../library/citationText'
import { validBibKey } from '../../library/keys'
import { organize } from '../../library/organization'
import { addCandidates, doiKey, entries, screen } from '../../library/records'
import { removePaper, restorePaper } from '../../library/removal'
import { currentCell, mustConfirm, prepareVersion, sameAnchor, saveCell } from '../../library/reviewHistory'
import { saveTopic } from '../../library/topics'
import { markKey } from '../../reader/annotations'
import { changeTranslations, sameLine } from '../../reader/lineTranslations'
import { maxStudyPages, studyRecord, tasks } from '../../reader/study'
import {
  check,
  find,
  id,
  integer,
  option,
  optionalText,
  source,
  text,
  tool,
  verifySource,
  yesNo,
} from './fields'

export const libraryTools = [
  tool(
    'save_reference',
    '新建书目需 title。传 paperId 可更新书目或全文元数据，不替换 PDF。',
    {
      paperId: id,
      title: text(2000),
      authors: text(10000, true),
      year: text(32, true),
      doi: text(512, true),
      venue: text(512, true),
      tags: text(2000, true),
      abstract: optionalText,
      bibKey: text(80, true),
    },
    [],
    (p, { paperId, ...fields }) => {
      if (fields.title) fields.title = fields.title.trim()
      if (fields.doi) fields.doi = cleanDoi(fields.doi.trim())
      if (fields.bibKey) check(validBibKey(fields.bibKey), '书目引用键无效')
      if (paperId) {
        const list = entries(p)
        const item = find(list, paperId, '文献')
        check(Object.keys(fields).length, '请指定要修改的书目字段')
        if (fields.doi)
          check(
            !list.some((row) => row.id !== paperId && doiKey(row) === doiKey({ doi: fields.doi! })),
            '已有相同 DOI 的文献',
          )
        Object.assign(item, fields)
        return { paperId }
      }
      check(fields.title, '请填写文献标题')
      const citation = {
        authors: '',
        year: '',
        doi: '',
        tags: '',
        abstract: '',
        ...fields,
        title: fields.title,
      }
      const target = { ...p }
      check(addCandidates(target, [citation]), '书目重复或需要在文献库中确认')
      p.candidates = target.candidates
      return { paperId: p.candidates![0].id }
    },
  ),
  tool(
    'screen_paper',
    '更新文献筛选，排除需填写 reason，pending 恢复为待筛选。',
    {
      paperId: id,
      status: option('included', 'excluded', 'pending'),
      reason: text(2000),
    },
    ['paperId', 'status'],
    (p, a) => {
      find(entries(p), a.paperId, '文献')
      check(
        screen(
          p,
          a.paperId,
          a.status === 'pending' ? undefined : { status: a.status, reason: a.reason?.trim() ?? '' },
        ),
        '请填写排除原因',
      )
      return { paperId: a.paperId, status: a.status }
    },
  ),
  tool(
    'save_topic',
    '新建或修改文献主题，指定 parentId 可建立子主题。传空字符串移到顶层。',
    {
      name: text(160),
      topicId: id,
      parentId: text(256, true),
    },
    ['name'],
    (p, a) => {
      const old = a.topicId ? find(p.topics, a.topicId, '主题') : undefined
      const parentId = a.parentId === undefined ? old?.parentId : a.parentId || undefined
      const result = saveTopic(p, a.name, parentId, a.topicId)
      check(result.id, result.error || '无法保存主题')
      return { topicId: result.id }
    },
  ),
  tool(
    'file_paper',
    '将书目或全文归入指定主题，或从主题移出。',
    { paperId: id, topicId: id, action: option('attach', 'detach') },
    ['paperId', 'topicId', 'action'],
    (p, a) => {
      find(entries(p), a.paperId, '文献')
      find(p.topics, a.topicId, '主题')
      const changed = !!organize(p, new Set([a.paperId]), { type: a.action, topicId: a.topicId })
      return { paperId: a.paperId, topicId: a.topicId, changed }
    },
  ),
  tool(
    'trash_paper',
    '从项目移除全文，可恢复。保留历史引用和 PDF 文件。',
    { paperId: id },
    ['paperId'],
    (p, a) => {
      check(removePaper(p, a.paperId), '找不到可移除的全文')
      return { paperId: a.paperId }
    },
  ),
  tool('restore_paper', '恢复移除的全文、批注和原有主题。', { paperId: id }, ['paperId'], (p, a) => {
    check(restorePaper(p, a.paperId), '找不到可恢复的全文')
    return { paperId: a.paperId }
  }),
  tool(
    'update_matrix',
    '编辑全文对比矩阵的某一项，可附原文。checked 仅用于已经核对的原文。覆盖既有证据或综述需 confirm。',
    {
      paperId: id,
      field: option('method', 'dataset', 'result'),
      text: optionalText,
      source,
      checked: yesNo,
      selected: yesNo,
      confirm: yesNo,
    },
    ['paperId', 'field', 'text'],
    (p, a) => {
      const paper = find(p.papers, a.paperId, '全文文献')
      if (a.source) verifySource(p, a.source, paper.id)
      const base = currentCell(paper, a.field)
      const next = prepareVersion(
        paper,
        base,
        {
          ...base,
          text: a.text,
          source: a.source ?? base.source,
          noteId: !a.source || sameAnchor(base.source, a.source) ? base.noteId : undefined,
          checked: a.checked ?? (a.text.trim() === base.text && !a.source && !!base.checked),
        },
        a.selected,
      )
      check(!a.checked || next.checked, '已排除或没有原文的记录不可标为已核对')
      check(!a.selected || next.selected, '请先核对证据再选入综述')
      check(a.confirm || !mustConfirm(base, next), '这次修改会影响原文或已选综述，请核对后设置 confirm')
      const changed = saveCell(paper, a.field, next)
      return { paperId: paper.id, field: a.field, changed }
    },
  ),
  tool(
    'save_annotation',
    '指定 PDF 原文 source 添加标注。同一位置可更新颜色、样式或备注，保留原始标识。',
    {
      source,
      kind: option('highlight', 'underline', 'strike'),
      color: option('amber', 'green', 'blue', 'rose', 'purple'),
      note: optionalText,
    },
    ['source'],
    (p, a) => {
      verifySource(p, a.source)
      const paper = find(p.papers, a.source.paperId, '全文文献')
      const annotations = (paper.annotations ??= [])
      const key = markKey(a.source)
      const old = annotations.find((entry) => markKey(entry.source) === key)
      const entry: (typeof annotations)[number] = old ?? { id: uid(), source: a.source, note: '' }
      entry.note = a.note ?? entry.note
      entry.kind = a.kind ?? entry.kind ?? 'highlight'
      entry.color = a.color ?? entry.color ?? 'amber'
      if (!old) annotations.push(entry)
      return { paperId: paper.id, annotationId: entry.id }
    },
  ),
  tool(
    'save_line_translation',
    '在 PDF 选区原位显示译文。先用 vell_read_pdf 核对原文，每次传同页连续选区 source 及完整译文 text，可跨行。重复原句需指定 start、end，替换已有译文需 confirm。重叠译文自动切回原文并保留记录。',
    { source, language: text(80), text: text(4000), confirm: yesNo },
    ['source', 'language', 'text'],
    (p, a) => {
      const { start, end } = a.source
      check(start !== undefined && end !== undefined, '请先核对选区位置')
      const paper = find(p.papers, a.source.paperId, '全文文献')
      const anchor = { ...a.source, start, end }
      const old = paper.lineTranslations?.find((item) => sameLine(item.source, anchor))
      check(
        !old || a.confirm || (old.text === a.text.trim() && old.language === a.language),
        '请核对已有译文后设置 confirm',
      )
      const [saved] = changeTranslations(paper, {
        action: 'save',
        lines: [{ source: anchor, text: a.text, language: a.language }],
      })
      return {
        translationId: saved.id,
        paperId: paper.id,
        page: anchor.page,
        text: saved.text,
        hidden: false,
      }
    },
  ),
  tool(
    'set_line_translation',
    '按 vell_list_line_translations 返回的编号原位切换 PDF 选区。show 显示译文，hide 显示原文，delete 删除译文。重叠选区只显示当前译文，删除需在 Vell 确认。',
    { paperId: id, translationId: id, action: option('show', 'hide', 'delete') },
    ['paperId', 'translationId', 'action'],
    (p, { paperId, translationId, action }) => {
      const paper = find(p.papers, paperId, '全文文献')
      const [item] = changeTranslations(paper, { action, ids: [translationId] })
      return {
        translationId,
        paperId,
        page: item.source.page,
        action,
        deleted: action === 'delete',
        hidden: item.hidden,
      }
    },
  ),
  tool(
    'add_study',
    '记录外部生成的阅读结果。start 是 PDF 起始页，count 是页数。翻译必须填写 language。',
    {
      paperId: id,
      start: integer(),
      count: integer(1, maxStudyPages),
      task: option(...tasks),
      language: text(80),
      text: text(100000),
    },
    ['paperId', 'start', 'count', 'task', 'text'],
    (p, a) => {
      const paper = find(p.papers, a.paperId, '全文文献')
      check((a.task === '翻译') === !!a.language, '仅翻译任务需指定目标语言')
      const { text, ...target } = a
      const study = studyRecord(target, text, uid(), 'MCP')
      ;(paper.studies ??= []).unshift(study)
      return { paperId: paper.id, studyId: study.id }
    },
  ),
]
