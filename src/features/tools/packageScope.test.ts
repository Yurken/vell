import { createHash } from 'node:crypto'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { createProject } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { database } from '../workspace/storage'
import { checkPackage } from './checkPackage'
import { exportProject } from './exportProject'
import { packageScope } from './packageScope'

const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
const pdf = strToU8('%PDF-1.7\nORIGINAL_ONLY\n%%EOF')
const hidden = { privateExtension: '禁止夹带扩展字段' }
function example() {
  const p = createProject('合成课题')
  const paper = createPaper(digest(pdf), '禁止夹带文件名.pdf', pdf.length)
  paper.title = '参考文献'
  const source = { paperId: paper.id, page: 1, quote: '明确引用的原句', ...hidden }
  paper.evidence = { result: source }
  const screening = { status: 'excluded' as const, reason: '筛选记录甲', ...hidden }
  const history = { status: 'included' as const, reason: '筛选历史乙', ...hidden }
  paper.screening = screening
  paper.screeningHistory = [history]
  const mark = { id: 'a', note: '标注评论', source: { ...source, quote: '标注原句' }, ...hidden }
  paper.annotations = [mark]
  p.papers.push(paper)
  const candidate = {
    id: 'ref',
    title: '候选研究',
    authors: '研究者',
    year: '2025',
    doi: '',
    tags: '领域',
    abstract: '普通摘要',
    screening,
    screeningHistory: [history],
    ...hidden,
  }
  p.candidates = [candidate]
  p.topics = [{ id: 't', name: '研究主题', entryIds: ['ref'], ...hidden }]
  p.notes = [{ id: 'n', text: '笔记正文', modified: 2, fileName: '禁止夹带本地文件名.md', source }]
  const run = {
    id: 'r',
    name: '测量',
    result: '12',
    unit: 'ms',
    config: '复现参数',
    seed: '复现种子',
    environment: '复现环境',
    revision: '复现代码版本',
    dataVersion: '复现数据版本',
    group: '复现分组',
    sampleCount: 13,
    reported: '复现报告值',
    interpretation: '复现解释',
    repository: '禁止夹带仓库',
    log: '禁止夹带日志',
    created: 1,
    source,
    ...hidden,
  }
  p.runs = [run, { ...run, id: 'f', status: '失败', result: '中断前记录', failure: '故障说明' }]
  p.drafts[0].blocks = [{ id: 'b', text: '正文', source, extraSources: [source], runId: 'r' }]
  p.assistantDraft = '禁止夹带提问'
  return p
}

afterEach(() => {
  vi.restoreAllMocks()
})

for (const originals of [false, true]) {
  for (const reviews of [false, true]) {
    for (const details of [false, true]) {
      it(
        '资料包范围与索引、正文、校验清单一致 ' + JSON.stringify({ originals, reviews, details }),
        async () => {
          const read = vi.spyOn(database, 'readPdf').mockResolvedValue(pdf)
          const project = example()
          const before = structuredClone(project)
          const options = { originals, reviews, details }
          const scope = packageScope(project, options)
          const bytes = await exportProject(project, options)
          const files = unzipSync(bytes)
          expect(Object.keys(files)).toHaveLength(scope.count)
          const text = (name: string) => strFromU8(files[name])
          const all = Object.entries(files)
            .map(([name, data]) => name + '\n' + strFromU8(data))
            .join('\n')
          expect(all).not.toContain('禁止夹带')
          expect(all).toContain('明确引用的原句')
          expect(all).toContain('普通摘要')
          expect(all).toContain('研究主题')
          expect(all.includes('ORIGINAL_ONLY')).toBe(originals)
          expect(read).toHaveBeenCalledTimes(Number(originals))
          expect(text('README.md')).toContain(scope.summary + ' · 共 ' + scope.count + ' 个文件')
          expect(text('README.md').includes('另附 ')).toBe(!!scope.optional)
          if (scope.optional) expect(text('README.md')).toContain(scope.optional)
          for (const name of ['文献.json', '候选书目.json']) {
            const [record] = JSON.parse(text(name))
            expect('screening' in record).toBe(reviews)
            expect('screeningHistory' in record).toBe(reviews)
          }
          for (const marker of ['筛选记录甲', '筛选历史乙', '标注评论', '标注原句'])
            expect(all.includes(marker)).toBe(reviews)
          const [measured, failure] = JSON.parse(text('实验.json'))
          expect(measured).toMatchObject({ result: '12', unit: 'ms' })
          expect(failure.status).toBe('失败')
          for (const key of [
            'config',
            'environment',
            'revision',
            'dataVersion',
            'seed',
            'sampleCount',
            'group',
            'reported',
            'interpretation',
          ])
            expect(key in measured).toBe(details)
          for (const marker of ['复现参数', '复现环境', '中断前记录', '故障说明'])
            expect(all.includes(marker)).toBe(details)
          const list = Object.entries(files).filter(([name]) => name !== 'SHA256SUMS')
          expect(text('SHA256SUMS')).toBe(
            list.map(([name, data]) => digest(data) + '  ' + name + '\n').join(''),
          )
          const checked = await checkPackage(new Blob([Uint8Array.from(bytes)]))
          expect(checked.files.every((f) => f.status === '一致')).toBe(true)
          expect(project).toEqual(before)
        },
      )
    }
  }
}

it('旧版附带原件参数不隐式选择标注、筛选或实验细节', async () => {
  vi.spyOn(database, 'readPdf').mockResolvedValue(pdf)
  const files = unzipSync(await exportProject(example(), true))
  expect(Object.keys(files)).toContain('Papers/1-参考文献.pdf')
  expect(
    Object.values(files)
      .map((bytes) => strFromU8(bytes))
      .join('\n'),
  ).not.toMatch(/复现参数|中断前记录|故障说明|标注原句|筛选记录甲/)
})
