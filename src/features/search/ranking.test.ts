import { describe, it, expect } from 'vitest'
import { createProject, currentDraft } from '../../shared/model'
import { newNote } from '../workspace/shared'
import { lexical, combine, cosine, terms } from './ranking'
import { sections, exactPages, projectPassages, pagePassages, vectorCorpus } from './corpus'
import { locateSource } from '../reader/shared'
import { keywordSearch } from './keywordSearch'
import { searchable } from './toolRecords'
import { identifyPage } from './identifiers'

describe('检索与段落定位', () => {
  it('关键词偶然重合时给最接近的独立语义候选留位置，不挤掉前两名、逐字命中或指定编号', () => {
    const p = createProject('检索')
    const rows = (values: string[]) => {
      p.notes = values.map((value) => newNote(value))
      return projectPassages(p, 'notes')
    }
    const scores = [0.21, 0.20, 0.19, 0.85, 0].map((score, index) => ({ score, index }))
    const strong = '编辑器在写入磁盘时自动重建索引'
    const weak = ['保存图片', '保存文件', '保存日志']
    const find = (q: string, texts: string[], matches = scores) => {
      const items = rows([...texts, strong, '未命中'])
      return combine(items, lexical(q, items), matches).map((p) => p.material.text)
    }
    const q = '文档保存后如何刷新搜索结果'
    expect(find(q, weak)).toEqual([weak[0], weak[1], strong, weak[2]])
    expect(find(q, weak, [])).toEqual(weak)
    const tie = scores.map((r, i) => (i === 0 ? { ...r, score: 0.85 } : r))
    expect(find(q, weak, tie)).toEqual([...weak, strong])
    expect(find('保存', weak)).toEqual([...weak, strong])
    const sameId = weak.map((t) => 'R28 ' + t)
    expect(find('R28 ' + q, sameId)).toEqual(sameId)
  })

  it('按本页片段和标题区分多个编号，同前缀以片段为准，只回报查询中的编号', () => {
    const rows = [
      { snippet: 'R28 实测结果', identifierTitle: 'R27 和 TKG‐42' },
      { snippet: 'MRR 保留三位', identifierTitle: '模板 R290' },
    ]
    expect(identifyPage('Ｒ２７ R28 r-28 TKG_42 tkg42 TKG-042', rows)).toEqual({
      candidateOnly: true,
      unmatchedIdentifiers: ['R27', 'TKG-042'],
      items: [
        { snippet: 'R28 实测结果', identifierMatches: { snippet: ['R28'], title: ['TKG_42'] } },
        { snippet: 'MRR 保留三位', identifierMatches: { snippet: [], title: [] } },
      ],
    })
    expect(identifyPage('MRR', rows)).toEqual({ items: rows.map(({ snippet }) => ({ snippet })) })
    expect(identifyPage('V2.10', [])).toEqual({ items: [], unmatchedIdentifiers: ['V2.10'], candidateOnly: true })
  })

  it('复合编号保留子实验和组别，连写两个完整编号时分别匹配', async () => {
    for (const [query, near] of [['R28-1', 'R28-2'], ['TKG-42_A', 'TKG-42_B'], ['V2.1-beta', 'V2.1-dev']]) {
      const rows = [near, query].map((id) => ({ record: id, text: id + ' MRR 实测', title: '' }))
      const hits = await keywordSearch(query + ' MRR', rows, () => {})
      expect(identifyPage(query, hits)).toMatchObject({
        unmatchedIdentifiers: [],
        items: [{ record: query, identifierMatches: { snippet: [query] } }],
      })
      expect(identifyPage(query, [{ snippet: near }]).unmatchedIdentifiers).toEqual([query])
    }
    expect(identifyPage('R27–R28', [{ snippet: 'R27' }]).unmatchedIdentifiers).toEqual(['R28'])
  })

  it('编号相同的记录优先，混合排序也不能用相似度带回其他编号', () => {
    const p = createProject('实验')
    p.notes = [
      { ...newNote('TKG-420 的批量大小为 20。'), title: 'TKG-420' },
      { ...newNote('TKG-042 的批量大小为 64。'), title: 'TKG-042' },
      { ...newNote('TKG-98 的批量大小为 32。'), title: 'TKG-98' },
      { ...newNote('为节省显存，每批取 24 个样本。'), title: 'TKG-42' },
      { ...newNote('批量大小与显存消耗的关系。'), title: '基础知识' },
    ]
    const items = projectPassages(p, 'notes')
    const scores = items.map((_, index) => ({ index, score: index === 3 ? 0.01 : 0.99 }))
    const find = (query: string, semantic = scores) =>
      combine(items, lexical(query, items), semantic).map((r) => r.searchTitle)
    for (const q of ['TKG-42', 'tkg_42', 'ＴＫＧ－４２', 'TKG42', 'TKG‑42']) {
      expect(find(q)).toEqual(['TKG-42'])
      expect(find(q, [])).toEqual(['TKG-42'])
    }
    expect(find('TKG-31')).toEqual([])
    expect(find('TKG-42 的批量大小')).toEqual(['TKG-42', '基础知识'])
    expect(find('TKG-42 和 TKG-98 的批量大小').slice(0, 2).sort()).toEqual(['TKG-42', 'TKG-98'])
    expect(find('批量大小', [])).toContain('TKG-420')
  })

  it('长笔记按标题编号核对后段，片段自身有编号时按原文判定', () => {
    const p = createProject('长篇记录')
    const lead = '说明。'.repeat(150)
    p.notes = [
      { ...newNote(lead + 'MRR 的测量结果为 0.361。'), title: 'R29' },
      { ...newNote(lead + 'MRR 的测量结果为 0.347。'), title: 'R28' },
      { ...newNote(lead + 'R29 的 MRR 的测量结果为 0.361。'), title: 'R28 附录' },
    ]
    const items = projectPassages(p, 'notes')
    const hits = combine(items, lexical('R28 的 MRR 的测量结果', items), [])
    expect(hits[0].material.text).toBe('MRR 的测量结果为 0.347。')
    expect(hits.map((r) => r.material.text).join('')).not.toContain('0.361')
  })

  it('正文中的 Markdown 标题约束后续片段，关键词仍能命中末尾实测值', async () => {
    const p = createProject('记录')
    const lead = '方法说明。'.repeat(300)
    p.notes = [
      newNote('# TKG-420\n' + lead + '批量大小为 20。'),
      newNote('---\ntitle: TKG-042\n---\n' + lead + '批量大小为 64。'),
      newNote('# TKG-42\n' + lead + '批量大小为 24。'),
    ]
    const q = 'TKG-42 批量大小'
    const items = projectPassages(p, 'notes')
    const ui = combine(items, lexical(q, items), [])
    expect(ui[0].material.text).toContain('批量大小为 24。')
    expect(ui.every((item) => item.hit.noteId === p.notes[2].id)).toBe(true)
    const found = await keywordSearch(q, searchable([p]), () => {})
    expect(found).toMatchObject([{ snippet: expect.stringContaining('批量大小为 24。') }])
  })

  it('工具重叠段和界面正文都不在编号中间截断，保留原始偏移', async () => {
    for (const [value, prefix] of [['TKG-420', 'TKG-42'], ['Ｖ２．１０', 'v2.1'], ['R29a', 'R29']]) {
      for (const boundary of [360, 416, 460]) {
        const text = '文'.repeat(boundary - value.length + 1) + value + ' 测量完成'
        const rows = [{ title: '', text, record: '实验' }]
        const snippets = sections(text).map(({ start, end }) => ({ material: { text: text.slice(start, end) } }))
        expect(lexical(prefix, snippets).words).toEqual([])
        expect(lexical(value, snippets).words).toHaveLength(1)
        expect(await keywordSearch(prefix, rows, () => {})).toEqual([])
        const [{ offset, snippet }] = await keywordSearch(value, rows, () => {})
        expect(snippet).toContain(value)
        expect(text.slice(offset, offset + snippet.length)).toBe(snippet)
      }
    }
  })

  it('保留含换行、连字与代理对的 PDF 原坐标', () => {
    const text = '示例'.repeat(229) + 'A🎯标记\nﬁnding note'
    const p = { id: 'pdf', title: '实验', pages: ['', text] }
    const [hit] = exactPages([p], '标记finding', 5)
    expect(hit.hit.source?.page).toBe(2)
    expect(locateSource(text, hit.hit.source!).span?.start).toBe(text.indexOf('标记'))
    const chunks = sections(text).map((s) => text.slice(s.start, s.end))
    expect(chunks[1].startsWith('🎯')).toBe(true)
    expect(pagePassages(p, 2).every((x) => locateSource(text, x.material.source!).span)).toBe(true)
  })
  it('检索范围不包含会话、记忆、日志、配置或写作便签', () => {
    const p = createProject('主题')
    const secret = 'PRIVATE-SAMPLE'
    p.notes.push(newNote('超参数复核'))
    p.runs.push({ id: '1', name: '实验1', result: '准确率提高', config: secret, created: 1, log: secret })
    p.assistantMemories = [{ id: 'a', text: secret, updated: 0 }]
    p.messages.push({ id: '2', question: secret, answer: secret })
    currentDraft(p).memo = secret
    currentDraft(p).blocks[0].text = '文稿第一段'
    const items = projectPassages(p, 'all')
    expect(items).toHaveLength(3)
    expect(JSON.stringify(items)).not.toContain(secret)
    expect(projectPassages(p, 'notes').map((p) => p.material.text)).toEqual(['超参数复核'])
    expect(projectPassages(p, 'write')[0].hit.passage?.blockId).toBe(currentDraft(p).blocks[0].id)
  })
  it('指定单篇 PDF 时不传其他文献或笔记', () => {
    const p = createProject('单篇')
    p.notes.push(newNote('私人笔记'))
    const items = vectorCorpus(
      p,
      'all',
      [
        { id: 'a', title: '甲', pages: ['允许检索'] },
        { id: 'b', title: '乙', pages: ['其他原件'] },
      ],
      'a',
    )
    expect(items.map((x) => x.material.text)).toEqual(['允许检索'])
  })
  it('中英文关键词与相似语义分别排序，同一文段只出现一次', () => {
    const p = createProject('课题')
    p.notes.push(newNote('方法的准确率'), newNote('精度提升'), newNote('召回率'))
    const items = projectPassages(p, 'notes')
    const ranking = lexical('准确率', items)
    expect(ranking.words).toEqual([0])
    expect(terms('F1 ablation 学习率')).toEqual(['f1', 'ablation', '学习', '习率'])
    expect(terms('TKG-042在验证集上MRR提升 F１准确率 C++ 0.312')).toEqual([
      'tkg-042',
      '在验',
      '验证',
      '证集',
      '集上',
      'mrr',
      '提升',
      'f1',
      '准确',
      '确率',
      'c++',
      '0.312',
    ])
    expect(terms('Mini-batch size was 0.35. GPU memory.')).toEqual([
      'mini-batch',
      'size',
      'was',
      '0.35',
      'gpu',
      'memory',
    ])
    const list = combine(items, ranking, [
      { index: 1, score: 0.96 },
      { index: 0, score: 0.7 },
      { index: 2, score: -0.1 },
    ])
    expect(list.map((p) => p.match)).toEqual(['混合', '语义'])
    expect(cosine(Float32Array.of(0, 1), Float32Array.of(0, 2))).toBe(1)
    expect(() => cosine(Float32Array.of(1), Float32Array.of(1, 2))).toThrow()
    expect(() => cosine(Float32Array.of(0), Float32Array.of(0))).toThrow()
  })
})
