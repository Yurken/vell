import { describe, it, expect } from 'vitest'
import { createProject } from '../../shared/model'
import { addCandidates, previewRecords, screen } from './records'
import { followSearch, recordResults, savedTerm, unfollowSearch } from './savedSearches'

const record = {
  title: '新结果',
  authors: 'Lin',
  year: '2025',
  doi: '10.0000/DEMO',
  abstract: '摘要',
  tags: '',
}

describe('手动刷新关注检索', () => {
  it('关注和取消只影响本项目，同一检索词不重复记录', () => {
    const p = createProject('一'),
      other = createProject('二')
    followSearch(p, '  Query    One ')
    followSearch(p, 'query One')
    expect(p.savedSearches).toHaveLength(1)
    expect(savedTerm(p, 'Query one')?.checked).toBeUndefined()
    expect(savedTerm(other, 'query one')).toBeUndefined()
    unfollowSearch(p, 'Query one')
    expect(p.savedSearches).toEqual([])
  })
  it('已见条目按 DOI 或规范化题名年份累积，不保存完整结果，临时离开列表后也不算首次出现', () => {
    const p = createProject('一')
    followSearch(p, 'query', [record])
    const saved = savedTerm(p, 'query')!
    expect(saved.checked).toBeTypeOf('number')
    recordResults(saved, [])
    recordResults(saved, [
      { ...record, doi: 'https://doi.org/10.0000/demo', title: '另一标题' },
      { ...record, doi: '' },
    ])
    expect(saved.seen).toEqual(['doi:10.0000/demo', 'title:新结果|2025'])
    expect(JSON.stringify(saved)).not.toContain('摘要')
  })
  it('检索重复的文献时沿用项目筛选理由，不覆盖用户选择', () => {
    const p = createProject('test')
    addCandidates(p, [record])
    const screening = { status: 'excluded' as const, reason: '样本不符合要求' }
    screen(p, p.candidates![0].id, screening)
    expect(previewRecords(p, [{ ...record, title: '标题修订' }])[0]).toMatchObject({
      status: 'candidate',
      screening,
    })
  })
})
