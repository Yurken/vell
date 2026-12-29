import { describe, expect, it } from 'vitest'
import { guidePrompt, parseGuide } from './guide'
import sample from './sample.json?raw'

function compact() {
  return {
    title: '两步变换',
    insight: '输入经投影得到输出。',
    summary: '检验数据流。',
    paper: 'Example',
    figure: 'Fig. 2',
    symbols: [{ symbol: 'D', meaning: '维度' }],
    nodes: [
      {
        id: 'a',
        name: '输入',
        role: '读入',
        category: 'input',
        intuition: '输入向量',
        formula: 'x\\in\\mathbb{R}^{D}',
        operation: 'embedding',
        bbox: [25, 0, 915, 1000],
        manual_box: true,
        note: '笔记',
        evidence: [{ kind: 'figure', locator: '图左', claim: '输入' }],
      },
      {
        id: 'b',
        name: '输出',
        role: '变换',
        category: 'output',
        intuition: '输出向量',
        phase: 'inference',
        inputs: [{ name: 'x', shape: '[D]' }],
        step: '投影后输出',
        code: 'y = W @ x',
        why: '匹配维度',
        loss: '维度不匹配',
        alt: '补零',
        test: '控制输出维度',
        evidence: [{ kind: 'inference', locator: '图右', claim: '输出' }],
      },
    ],
    edges: [{ source: 'a', target: 'b' }],
  }
}

describe('PaperScope guide import', () => {
  it('round-trips the original reference guide, with safe defaults and no trusted links', () => {
    const data = parseGuide(sample)
    expect(data.meta.title).toBe('Transformer 输入端')
    expect(data.groups).toEqual([])
    expect(data.nodes[0]).toMatchObject({
      operation: 'embedding',
      bbox: [60, 404, 455, 579],
      manual_box: true,
      evidence: [],
      rationale: { alternatives: [] },
    })
    expect(data.nodes[1].concepts).toEqual([])
    expect(data.nodes[0].papers[0].verified).toBe(false)
    expect(data.nodes[0].papers[0]).not.toHaveProperty('url')
    expect(parseGuide(JSON.stringify(data))).toEqual(data)
  })

  it('reads only the JSON literal in offline HTML, including the old single-script format', () => {
    const html =
      '<!doctype html><script>throw Error("unexpected")</script><script id="paperData">\nconst ARCH_DATA = ' +
      sample +
      ';\n</script><img src="https://invalid.example/">'
    const old =
      '<script>const ARCH_DATA = ' +
      sample +
      '; const IMAGE_DATA_URI = "data:image/svg+xml;base64,abc";</script>'
    for (const file of [html, old]) expect(parseGuide(file)).toEqual(parseGuide(sample))
    expect(() => parseGuide(html, true)).toThrow('JSON')
    expect(() => parseGuide('<script>const ARCH_DATA = launch();</script>')).toThrow('PaperScope')
    expect(() => parseGuide('<script>const ARCH_DATA = {"x": run()};</script>')).toThrow('JSON')
  })

  it('keeps local notes only on import and projects nested references onto the safe fields', () => {
    const data = parseGuide(sample)
    data.nodes[0].note = '手动核对过标注'
    for (const node of data.nodes) node.evidence.push({ kind: 'paper', locator: '§3', claim: '输入' })
    Object.assign(data.nodes[0].papers[0], { verified: true, url: 'javascript:alert()', raw: 'ignore' })
    Object.assign(data.nodes[0].mechanics, { script: 'ignore' })
    const text = JSON.stringify(data)
    const imported = parseGuide(text).nodes[0]
    expect(imported.note).toBe('手动核对过标注')
    expect(imported.manual_box).toBe(true)
    expect(imported.papers[0].verified).toBe(false)
    expect(JSON.stringify(imported)).not.toMatch(/javascript|ignore/)
    const generated = parseGuide(text, true)
    expect(generated.nodes[0]).not.toHaveProperty('note')
    expect(generated.nodes[0]).not.toHaveProperty('manual_box')
    expect(generated.nodes[0].papers[0].verified).toBe(false)
    expect(JSON.stringify(generated)).not.toMatch(/javascript|ignore/)
  })

  it('requires evidence on model responses and source-grounded imports', () => {
    expect(() => parseGuide(sample, true)).toThrow('缺少证据')
    const guide = parseGuide(sample)
    guide.meta.source_paper = { title: 'Example', figure: 'Fig. 3' }
    expect(() => parseGuide(JSON.stringify(guide))).toThrow('缺少证据')
    const data = compact()
    data.nodes[0].evidence[0].locator = ' '
    expect(() => parseGuide(JSON.stringify(data))).toThrow('证据位置')
    data.nodes[0].evidence = []
    expect(() => parseGuide(JSON.stringify(data))).toThrow('缺少证据')
  })

  it('normalizes a compact model answer into steps, preserving evidence and rationale', () => {
    const data = compact()
    const text = '<think>discard {}</think>\n~~~json\n' + JSON.stringify(data) + '\n~~~'
    const guide = parseGuide(text, true)
    expect(guide.meta.source_paper).toEqual({ title: 'Example', figure: 'Fig. 2' })
    expect(guide.symbol_glossary).toEqual(data.symbols)
    expect(guide.nodes[0].bbox).toEqual(data.nodes[0].bbox)
    expect(guide.nodes[0].mechanics.formula_latex).toEqual(data.nodes[0].formula)
    expect(guide.nodes[0]).not.toHaveProperty('manual_box')
    expect(guide.nodes[0]).not.toHaveProperty('note')
    expect(guide.nodes[1]).toMatchObject({
      stage: 1,
      lane: 0,
      operation: 'other',
      rationale: {
        why_here: '匹配维度',
        alternatives: ['补零'],
        ablation_impact: '维度不匹配',
        experiment_plan: '控制输出维度',
      },
      evidence: data.nodes[1].evidence,
      mechanics: { pseudocode: 'y = W @ x', formula_notes: [] },
    })
    expect(guide.steps[1]).toEqual({
      step_number: 2,
      title: '输出',
      phase: 'inference',
      focus_node: 'b',
      active_nodes: ['a', 'b'],
      active_edges: ['e1'],
      narration: '投影后输出',
    })
    expect(parseGuide(JSON.stringify(guide))).toEqual(guide)
  })

  it('discards only invalid model geometry and unknown operations while rejecting bad manual data', () => {
    for (const bbox of [[false, 0, 1, 1], [0, 1, 0, 2], [-1, 0, 2, 10], [0, 0, 1, 1001], [0, 1], 'ab']) {
      const data = compact()
      Object.assign(data.nodes[0], { bbox })
      const text = JSON.stringify(data)
      expect(() => parseGuide(text)).toThrow('标注框')
      expect(parseGuide(text, true).nodes[0]).not.toHaveProperty('bbox')
    }
    const data = compact()
    data.nodes[0].operation = 'unknown'
    expect(() => parseGuide(JSON.stringify(data))).toThrow('算子')
    expect(parseGuide(JSON.stringify(data), true).nodes[0].operation).toBe('other')
  })

  it('checks IDs, step coverage and graph references', () => {
    const data = parseGuide(sample)
    const check = (override: object, expected: string) => {
      expect(() => parseGuide(JSON.stringify({ ...data, ...override }))).toThrow(expected)
    }
    check({ nodes: [data.nodes[0], data.nodes[0]] }, '重复')
    check({ edges: [data.edges[0], data.edges[0]] }, '重复')
    check({ edges: [{ ...data.edges[0], source: 'missing' }] }, '不存在')
    check({ steps: data.steps.slice(0, 1) }, '未覆盖')
    check({ steps: [{ ...data.steps[0], active_edges: ['missing'] }] }, '引用')
    check({ steps: [{ ...data.steps[0], focus_node: 'add_pos' }] }, '引用')
    check({ steps: [{ ...data.steps[0], step_number: 2 }] }, '编号')
    check({ groups: [{ id: 'g', label: '分组', node_ids: ['missing'] }] }, '分组')
  })

  it('retains parallel and residual paths, including several incoming edges from one source', () => {
    const data = compact()
    const branch = { ...data.nodes[0], id: 'c', stage: 0, lane: 1 }
    const edges = [
      ...data.edges,
      { source: 'c', target: 'b', type: 'conditioning' },
      { source: 'a', target: 'b', type: 'residual' },
    ]
    const groups = [{ id: 'g', label: '两路输入', color: 'blue', node_ids: ['a', 'c'] }]
    const guide = parseGuide(
      JSON.stringify({ ...data, groups, edges, nodes: [data.nodes[0], branch, data.nodes[1]] }),
    )
    expect(guide.groups).toEqual(groups)
    expect(guide.steps[2].active_nodes).toEqual(['a', 'c', 'b'])
    expect(guide.steps[2].active_edges).toEqual(['e1', 'e2', 'e3'])
    expect(guide.edges.map((e) => e.type)).toEqual(['main', 'conditioning', 'residual'])
  })

  it('rejects oversized or malformed input with readable errors', () => {
    const data = compact()
    const check = (override: object, expected: string) => {
      expect(() => parseGuide(JSON.stringify({ ...data, ...override }))).toThrow(expected)
    }
    check({ nodes: Array(49).fill(data.nodes[0]) }, '过多')
    check({ edges: Array(151).fill(data.edges[0]) }, '过多')
    check({ nodes: [{ ...data.nodes[0], lane: 101 }] }, '层级')
    check({ nodes: [{ ...data.nodes[0], note: 'a'.repeat(6001) }] }, '6000')
    check({ nodes: [{ ...data.nodes[0], formula: '\tfrac' }] }, '控制字符')
    expect(() => parseGuide('x'.repeat(650001))).toThrow('过大')
    expect(() => parseGuide('not JSON', true)).toThrow('JSON')
    expect(() => parseGuide('{"error":"未找到方法图"}', true)).toThrow('未找到方法图')
  })

  it('bounds the prompt, labels page and evidence limits, and provides a parsable schema', () => {
    const prompt = guidePrompt(3, '', '关注位置编码')
    expect(prompt).toContain('PDF 第 3 页')
    expect(prompt).toContain('关注位置编码')
    expect(prompt).toContain('未附正文')
    expect(prompt).toContain('bbox')
    const example = prompt.split('\n').find((line) => line.startsWith('{"title"'))
    expect(parseGuide(example!, true).steps.length).toBe(2)
    const long = guidePrompt(1, 'x'.repeat(60000) + 'extra', 'y'.repeat(1200) + 'extra')
    expect(long).not.toContain('extra')
    expect(long.length).toBeLessThanOrEqual(64000)
  })
})
