import { texManuscript } from '../../writing/importTex'
import { reviseSource } from '../../writing/texChanges'
import { premiseSources } from '../../notes/premises'
import { renameSource } from '../../writing/sourceDocument'
import { updateTexFile } from '../../writing/texFiles'
import { insertTexCitation } from '../../writing/texCitation'
import { importedDraft } from '../../writing/importText'
import { newDraft } from '../../../shared/model'
import { hasResult } from '../../experiments/comparisonData'
import { replaceCitations } from '../../writing/citationEdit'
import { applyInsert } from '../../writing/insert'
import { runChoice, runVersionIssue } from '../../writing/runCitations'
import { restoreDraft, setBlockText, snapshot } from '../../writing/shared'
import { check, find, id, optionalText, source, text, tool, verifySource, yesNo } from './fields'

export const writingTools = [
  tool(
    'insert_tex_citation',
    '在 LaTeX 主文件或章节插入引用。先用 vell_export_draft 的 bibliography 和 tex 核对书目与文件。afterText 为文件中只出现一次的原文，在其后插入。用 citationKey 引用已有条目，或用文献库 paperId 自动匹配。只有明确提供已关联的 bibFile 才可为未匹配原文追加书目，此时省略 citationKey。返回实际引用键、光标位置和 added 是否新增书目。已有引用会合并，确认后保存修改前版本。',
    {
      draftId: id,
      fileName: text(255),
      citationKey: text(80),
      paperId: id,
      bibFile: text(255),
      afterText: text(2000),
    },
    ['draftId', 'fileName', 'afterText'],
    (p, a) => insertTexCitation(p, find(p.drafts, a.draftId, '文稿'), a),
  ),
  tool(
    'save_draft_file',
    '为 LaTeX 文稿新增或编辑 .tex、.bib 等附属文件。用 vell_export_draft 的 files、tex 和 fileName 读取文件。修改或移除须提供完整原文 expectedText。主文件请用 vell_save_draft。',
    {
      draftId: id,
      fileName: text(255),
      text: text(100000, true),
      expectedText: text(100000, true),
      remove: yesNo,
    },
    ['draftId', 'fileName'],
    (p, a) => {
      const d = find(p.drafts, a.draftId, '文稿')
      check(
        a.remove ? a.text === undefined && a.expectedText !== undefined : a.text !== undefined,
        '请提供文件内容，移除时仅提供原文和 remove。',
      )
      const next = { ...d }
      updateTexFile(next, a.fileName, a.text?.replace(/\r\n?/g, '\n'), a.expectedText)
      if (a.expectedText !== undefined) {
        snapshot(d, p)
        d.versions[0].label = '修改 ' + a.fileName + ' 前'
      }
      d.texProject = next.texProject
      d.cursor = next.cursor
      return { draftId: d.id, fileName: a.fileName, removed: !!a.remove }
    },
  ),
  tool(
    'save_draft',
    '新建或编辑 LaTeX 文稿。tex 可含文档类、导言区和完整排版。改已有源码需提供 draftId 和从 vell_export_draft 读取的完整 expectedTex，保留关联图片和引用，自动保存修改前版本。也可仅修改标题或备忘。',
    {
      draftId: id,
      title: text(1000),
      tex: text(100000),
      expectedTex: text(100000, true),
      memo: optionalText,
    },
    [],
    (p, a) => {
      check(!a.draftId || !a.tex || a.expectedTex !== undefined, '未提供 expectedTex 的 TeX 导入只能新建文稿')
      check(a.expectedTex === undefined || (a.draftId && a.tex), '修改源码需要 draftId 和 tex')
      const preview = a.tex && !a.draftId ? texManuscript(a.tex) : undefined
      const d = a.draftId
        ? find(p.drafts, a.draftId, '文稿')
        : preview
          ? importedDraft(preview, preview.title || '未命名文稿')
          : newDraft()
      if (a.draftId && a.tex && a.expectedTex !== undefined)
        reviseSource(p, d, a.expectedTex, a.tex.replace(/\r\n?/g, '\n'), true)
      if (a.title) renameSource(d, a.title.trim())
      if (a.memo !== undefined) d.memo = a.memo
      if (!a.draftId) p.drafts.unshift(d)
      return { draftId: d.id, ...(a.tex && { blocks: d.blocks.length, warnings: preview?.warnings ?? [] }) }
    },
  ),
  tool(
    'save_paragraph',
    '追加 LaTeX 段落。公式、equation 和 tabular 各占一段。不使用 Markdown 标题或表格。可指定 afterId、section 章节标题，或关联笔记、PDF 原文、实验。提供 blockId 仅修订原段文字，用 expectedText 防止覆盖新内容。',
    {
      draftId: id,
      blockId: id,
      afterId: id,
      section: yesNo,
      text: text(100000),
      expectedText: text(100000, true),
      source,
      noteId: id,
      runId: id,
    },
    ['draftId', 'text'],
    (p, a) => {
      const d = find(p.drafts, a.draftId, '文稿')
      if (a.blockId) {
        const b = find(d.blocks, a.blockId, '段落')
        check(
          !a.afterId && !a.source && !a.noteId && !a.runId && a.section === undefined,
          '修订段落时不能调整位置、类型或出处',
        )
        check(a.expectedText === undefined || a.expectedText === b.text, '段落内容已变化，请重新读取')
        if (b.text !== a.text) {
          const before = structuredClone(b)
          setBlockText(b, a.text)
          d.lastRewrite = { before, after: structuredClone(b) }
          delete d.lastInsert
          if (d.cursor?.blockId === b.id)
            d.cursor = { blockId: b.id, offset: Math.min(d.cursor.offset, b.text.length) }
        }
        return { draftId: d.id, blockId: b.id }
      }
      check(a.expectedText === undefined, '请为 expectedText 提供 blockId')
      check(!a.section || (!a.source && !a.runId && !a.noteId), '章节标题不能关联出处')
      check(!a.noteId || !a.source, '引用笔记时沿用笔记原始出处，请勿另外填写原文')
      if (a.source) verifySource(p, a.source)
      const note = a.noteId ? find(p.notes, a.noteId, '笔记') : undefined
      const run = a.runId ? find(p.runs, a.runId, '实验') : undefined
      if (run) check(hasResult(run) && !runVersionIssue(d, run), '实验缺少有效结果或版本不一致')
      const after = a.afterId || d.blocks.at(-1)?.id
      const active = p.draftId
      check(
        after &&
          applyInsert(
            p,
            {
              draftId: d.id,
              projectId: p.id,
              text: a.text,
              source: a.source ?? note?.source,
              extraSources: note && premiseSources(note),
              noteId: a.noteId,
              web: note?.web,
              run,
            },
            after,
          ),
        '插入位置或出处无效，请重新读取文稿',
      )
      p.draftId = active
      const blockId = d.lastInsert!.id
      if (a.section) find(d.blocks, blockId, '段落').section = true
      return { draftId: d.id, blockId }
    },
  ),
  tool(
    'add_citation',
    '在已有段落追加 PDF 引文或实验引用，不改变正文、已有引用或快照。',
    {
      draftId: id,
      blockId: id,
      source,
      runId: id,
    },
    ['draftId', 'blockId'],
    (p, a) => {
      const d = find(p.drafts, a.draftId, '文稿')
      const b = find(d.blocks, a.blockId, '段落')
      check(a.source || a.runId, '请提供原文出处或实验记录')
      if (a.source) verifySource(p, a.source)
      const run = a.runId ? find(p.runs, a.runId, '实验') : undefined
      if (run) check(hasResult(run), '仅可引用有实测结果的实验')
      const sources = [...(b.extraSources ?? [])]
      if (a.source) sources.push(a.source)
      check(
        replaceCitations(p, d, b, sources, { add: run ? [runChoice(run)] : [], remove: [] }),
        '引用重复、版本不一致或段落不可引用',
      )
      return { draftId: d.id, blockId: b.id }
    },
  ),
  tool(
    'snapshot_draft',
    '保存文稿版本，同时冻结引文与实验结果。',
    { draftId: id, label: text(160) },
    ['draftId'],
    (p, a) => {
      const d = find(p.drafts, a.draftId, '文稿')
      snapshot(d, p)
      const version = d.versions[0]
      if (a.label) version.label = a.label
      return { draftId: d.id, versionId: version.id }
    },
  ),
  tool(
    'restore_draft',
    '把指定历史版本恢复为新文稿，不覆盖现有文稿。',
    { draftId: id, versionId: id },
    ['draftId', 'versionId'],
    (p, a) => {
      const d = find(p.drafts, a.draftId, '文稿')
      const restored = restoreDraft(find(d.versions, a.versionId, '历史版本'))
      p.drafts.unshift(restored)
      return { draftId: restored.id, versionId: a.versionId }
    },
  ),
]
